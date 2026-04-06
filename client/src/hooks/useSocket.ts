import { useEffect, useRef } from "react";
import { connectSocket, disconnectSocket, getSocket } from "../api/socket";
import { useAgentStore } from "../stores/agents";
import { useListenerStore } from "../stores/listeners";
import { useJobStore } from "../stores/jobs";
import { useEventStore } from "../stores/events";
import { useConnectionStore } from "../stores/connection";
import { useToastStore } from "../stores/toast";
import { useChatStore } from "../stores/chat";
import { useActionTabStore, parseTasklist, parseNetstat, parseServicesCsv, parseScQuery, parseSchtasks, parseWhoamiPriv, parseGetChildItem, parseDriveList, extractPathFromLsOp, buildLsCommand, DOWNLOAD_OP_PREFIX, extractPathFromDownloadOp, UPLOAD_OP_PREFIX, extractPathFromUploadOp, filenameFromPath, isSamDumpDownload, isSamDumpCleanup, isSamDumpRegSave, isLsassDumpOp, isNtdsDumpOp, isSnafflerOp, isPrivescOp } from "../stores/actionTabs";
import { ParadigmClient } from "../api/client";
import { resolveJob, rejectJob, setJobPoller } from "../lib/jobWaiter";
import type { Agent, Job, Listener, ChatMessage } from "../api/types";
import { shortId } from "../lib/utils";
import { consumePendingDownload } from "../lib/pendingDownloads";

export function useSocket(serverUrl: string) {
  const connectedRef = useRef(false);

  const { addAgent, removeAgent, updateAgent } = useAgentStore();
  const { addListener, removeListener } = useListenerStore();
  const { setJob } = useJobStore();
  const { addEvent } = useEventStore();
  const { setConnected, token } = useConnectionStore();
  const { addProcessResult, addNetstatResult, addServiceResult, addScheduledTaskResult, addPrivilegeResult, updateFileBrowserListing, updateFileBrowserDrives, setFileBrowserError } = useActionTabStore();
  const { addToast } = useToastStore();
  const { addMessage: addChatMessage } = useChatStore();

  useEffect(() => {
    if (!serverUrl || connectedRef.current) return;

    const socket = connectSocket(serverUrl, token);
    connectedRef.current = true;

    // Set up polling fallback for missed WebSocket job_done events
    const pollerClient = new ParadigmClient(serverUrl, token);
    setJobPoller((jobId) => pollerClient.getJob(jobId));

    socket.on("connect", () => {
      setConnected(true);
      addEvent("connected", `Connected to ${serverUrl}`);
    });

    socket.on("disconnect", () => {
      // Don't call setConnected(false) here — it triggers App.tsx to pass
      // serverUrl="" to useSocket, which fires the cleanup effect and kills
      // the socket permanently. Socket.IO will auto-reconnect and the
      // "connect" handler will set connected=true again.
      addEvent("disconnected", "Disconnected from server, reconnecting...");
    });

    socket.on("connect_error", (err) => {
      // Don't call setError() — it sets connected=false which triggers
      // App.tsx to tear down the socket, preventing auto-reconnect.
      // Socket.IO will keep retrying automatically.
      addEvent("error", `Connection error: ${err.message}`);
    });

    socket.on("agent_new", (agent: Agent) => {
      addAgent(agent);
      addEvent("agent_new", `Agent registered: ${agent.username}@${agent.hostname} (${shortId(agent.id)})`);
    });

    socket.on("agent_removed", (agent: Agent) => {
      removeAgent(agent.id);
      addEvent("agent_removed", `Agent removed: ${agent.username}@${agent.hostname} (${shortId(agent.id)})`);
    });

    socket.on("agent_checkin", (agent: Agent) => {
      updateAgent(agent);
    });

    socket.on("job_queued", (data: { id: string; op: string; agent_id: string }) => {
      addEvent("job_queued", `Job queued: ${data.op} -> ${shortId(data.agent_id)}`);
    });

    socket.on("job_done", (job: Job) => {
      setJob(job);
      // Resolve any pending job waiters (used by multi-step orchestration like SAM dump)
      resolveJob(job);
      // Skip SAM dump internal ops from event log noise
      const isSamInternal = isSamDumpDownload(job.op) || isSamDumpCleanup(job.op) || isSamDumpRegSave(job.op);
      const isLsassInternal = isLsassDumpOp(job.op);
      const isNtdsInternal = isNtdsDumpOp(job.op);
      const isSnafflerInternal = isSnafflerOp(job.op);
      const isPrivescInternal = isPrivescOp(job.op);
      if (!isSamInternal && !isLsassInternal && !isNtdsInternal && !isSnafflerInternal && !isPrivescInternal) {
        const status = job.ok ? "completed" : "failed";
        addEvent("job_done", `Job ${shortId(job.id)} ${status}: ${job.op}`);
        // Emit job output as inline event entries (replaces OutputPanel)
        addEvent("job_output", `$ ${job.op}`, { ok: job.ok ?? job.status === "completed" });
        if (job.result !== undefined && job.result !== "") {
          addEvent("job_output", job.result, { ok: job.ok ?? job.status === "completed" });
        }
      }
      // Route tasklist results to action tabs
      if (job.op.startsWith("tasklist") && job.ok !== false && job.result) {
        const agents = useAgentStore.getState().agents;
        const agent = agents.find((a) => a.id === job.agent_id);
        const label = agent ? `${agent.username}@${agent.hostname}` : shortId(job.agent_id);
        addProcessResult({
          agentId: job.agent_id,
          agentLabel: label,
          entries: parseTasklist(job.result),
          raw: job.result,
          timestamp: new Date().toISOString(),
        });
      }
      // Route netstat results to action tabs
      if (job.op.startsWith("netstat") && job.ok !== false && job.result) {
        const agents = useAgentStore.getState().agents;
        const agent = agents.find((a) => a.id === job.agent_id);
        const label = agent ? `${agent.username}@${agent.hostname}` : shortId(job.agent_id);
        addNetstatResult({
          agentId: job.agent_id,
          agentLabel: label,
          entries: parseNetstat(job.result),
          raw: job.result,
          timestamp: new Date().toISOString(),
        });
      }
      // Route service results to action tabs (Get-CimInstance CSV or sc.exe query fallback)
      if ((job.op.includes("Win32_Service") || job.op.startsWith("sc query") || job.op.startsWith("sc.exe query")) && job.ok !== false && job.result) {
        const agents = useAgentStore.getState().agents;
        const agent = agents.find((a) => a.id === job.agent_id);
        const label = agent ? `${agent.username}@${agent.hostname}` : shortId(job.agent_id);
        const parser = job.op.includes("Win32_Service") ? parseServicesCsv : parseScQuery;
        addServiceResult({
          agentId: job.agent_id,
          agentLabel: label,
          entries: parser(job.result),
          raw: job.result,
          timestamp: new Date().toISOString(),
        });
      }
      // Route schtasks results to action tabs
      if (job.op.startsWith("schtasks") && job.ok !== false && job.result) {
        const agents = useAgentStore.getState().agents;
        const agent = agents.find((a) => a.id === job.agent_id);
        const label = agent ? `${agent.username}@${agent.hostname}` : shortId(job.agent_id);
        addScheduledTaskResult({
          agentId: job.agent_id,
          agentLabel: label,
          entries: parseSchtasks(job.result),
          raw: job.result,
          timestamp: new Date().toISOString(),
        });
      }
      // Route whoami /priv results to action tabs
      if (job.op.startsWith("whoami /priv") && job.ok !== false && job.result) {
        const agents = useAgentStore.getState().agents;
        const agent = agents.find((a) => a.id === job.agent_id);
        const label = agent ? `${agent.username}@${agent.hostname}` : shortId(job.agent_id);
        addPrivilegeResult({
          agentId: job.agent_id,
          agentLabel: label,
          entries: parseWhoamiPriv(job.result),
          raw: job.result,
          timestamp: new Date().toISOString(),
        });
      }
      // Route download results — decode base64 and trigger browser download (only for this operator's downloads)
      if (job.op.startsWith(DOWNLOAD_OP_PREFIX) && !isSamDumpDownload(job.op) && consumePendingDownload(job.id)) {
        const filePath = extractPathFromDownloadOp(job.op);
        if (filePath) {
          const filename = filenameFromPath(filePath);
          if (job.ok === false) {
            const reason = job.result || "Unknown error";
            addToast(`Download failed: ${filename} — ${reason}`, "error");
          } else if (job.result) {
            try {
              const raw = atob(job.result.trim());
              const bytes = new Uint8Array(raw.length);
              for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
              const blob = new Blob([bytes]);
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = filename;
              a.click();
              URL.revokeObjectURL(url);
              const sizeMB = (bytes.length / (1024 * 1024)).toFixed(1);
              const sizeKB = (bytes.length / 1024).toFixed(1);
              const sizeStr = bytes.length >= 1024 * 1024 ? `${sizeMB} MB` : `${sizeKB} KB`;
              addToast(`Downloaded ${filename} (${sizeStr})`, "success");
            } catch {
              addToast(`Failed to decode download: ${filename}`, "error");
              addEvent("error", `Failed to decode download: ${filename}`);
            }
          }
        }
      }
      // Route upload results — toast success/failure, auto-refresh file browser
      if (job.op.startsWith(UPLOAD_OP_PREFIX)) {
        const filePath = extractPathFromUploadOp(job.op);
        if (filePath) {
          const filename = filenameFromPath(filePath);
          if (job.ok === false) {
            const reason = job.result || "Unknown error";
            addToast(`Upload failed: ${filename} — ${reason}`, "error");
          } else {
            addToast(`Uploaded ${filename}`, "success");
            // Auto-refresh the parent directory in file browser if it's being viewed
            const lastSlash = filePath.lastIndexOf("\\");
            const parentPath = lastSlash > 2 ? filePath.substring(0, lastSlash) : filePath.substring(0, 3);
            const browserState = useActionTabStore.getState().fileBrowserTabs[job.agent_id];
            if (browserState && browserState.cache[parentPath]) {
              const { serverUrl, token } = useConnectionStore.getState();
              const client = new ParadigmClient(serverUrl, token);
              client.enqueue(job.agent_id, buildLsCommand(parentPath)).catch(() => {});
            }
          }
        }
      }
      // Route Get-ChildItem results to file browser
      if (job.op.startsWith("Get-ChildItem -Path '")) {
        const path = extractPathFromLsOp(job.op);
        if (path) {
          if (job.ok === false) {
            setFileBrowserError(job.agent_id, job.result || "Access denied");
          } else {
            // Success — empty result means empty directory
            updateFileBrowserListing(job.agent_id, path, parseGetChildItem(job.result || ""));
          }
        }
      }
      // Route Get-PSDrive results to file browser
      if (job.op.startsWith("Get-PSDrive -PSProvider FileSystem") && job.ok !== false && job.result) {
        updateFileBrowserDrives(job.agent_id, parseDriveList(job.result));
      }
    });

    socket.on("job_cancelled", (job: Job) => {
      setJob(job);
      rejectJob(job.id, "Job cancelled");
      addEvent("job_cancelled", `Job ${shortId(job.id)} cancelled: ${job.op}`);
    });

    socket.on("listener_new", (listener: Listener) => {
      addListener(listener);
      addEvent("listener_new", `Listener created: ${listener.name} on ${listener.url}`);
    });

    socket.on("listener_removed", (listener: Listener) => {
      removeListener(listener.id);
      addEvent("listener_removed", `Listener removed: ${listener.name}`);
    });

    socket.on("chat_message", (msg: ChatMessage) => {
      addChatMessage(msg);
      const me = useConnectionStore.getState().username;
      if (msg.username !== me) {
        addToast(`${msg.username}: ${msg.message}`, "info");
      }
    });

    return () => {
      const sock = getSocket();
      if (sock) sock.removeAllListeners();
      disconnectSocket();
      connectedRef.current = false;
    };
  }, [serverUrl, token, addAgent, removeAgent, updateAgent, addListener, removeListener, setJob, addEvent, setConnected, addToast, addChatMessage, addProcessResult, addNetstatResult, addServiceResult, addScheduledTaskResult, addPrivilegeResult, updateFileBrowserListing, updateFileBrowserDrives, setFileBrowserError]);
}

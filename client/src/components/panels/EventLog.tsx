import React, { useRef, useEffect, useCallback, useState } from "react";
import { useEventStore } from "../../stores/events";
import { useActionTabStore, processTabId, netstatTabId, serviceTabId, scheduledTaskTabId, privilegeTabId, fileBrowserTabId, samDumpTabId, snafflerTabId } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { formatTime } from "../../lib/utils";
import { ScrollText, Copy, List, Network, Cog, CalendarClock, Shield, FolderOpen, Database, Search, Loader2, X } from "lucide-react";
import { ContextMenu } from "./ContextMenu";
import { ProcessesPanel } from "./ProcessesPanel";
import { NetstatPanel } from "./NetstatPanel";
import { ServicesPanel } from "./ServicesPanel";
import { ScheduledTasksPanel } from "./ScheduledTasksPanel";
import { PrivilegesPanel } from "./PrivilegesPanel";
import { FileBrowserPanel } from "./FileBrowserPanel";
import { SamDumpPanel } from "./SamDumpPanel";
import { SnafflerPanel } from "./SnafflerPanel";
import type { EventType } from "../../api/types";

const EVENT_COLORS: Record<string, string> = {
  agent_new: "var(--success)",
  agent_removed: "var(--error)",
  agent_checkin: "var(--text-muted)",
  job_queued: "var(--info)",
  job_done: "var(--success)",
  job_output: "var(--text-primary)",
  help: "var(--text-secondary)",
  listener_new: "var(--success)",
  listener_removed: "var(--error)",
  connected: "var(--success)",
  disconnected: "var(--error)",
  error: "var(--error)",
  job_cancelled: "var(--warning)",
};

const EVENT_PREFIX: Record<string, string> = {
  agent_new: "[+]",
  agent_removed: "[-]",
  agent_checkin: "[~]",
  job_queued: "[JOB]",
  job_done: "[OK]",
  job_output: "",
  help: "[?]",
  listener_new: "[+]",
  listener_removed: "[-]",
  connected: "[+]",
  disconnected: "[-]",
  error: "[!]",
  job_cancelled: "[X]",
};

// Left border accent color per event type
const EVENT_BORDER: Record<string, string> = {
  agent_new: "var(--success)",
  agent_removed: "var(--error)",
  job_queued: "var(--accent)",
  job_done: "var(--success)",
  listener_new: "var(--success)",
  listener_removed: "var(--error)",
  connected: "var(--success)",
  disconnected: "var(--error)",
  error: "var(--error)",
  job_cancelled: "var(--warning)",
};

// Background tint class per event type
const EVENT_TINT: Record<string, string> = {
  agent_new: "event-tint-success",
  agent_removed: "event-tint-error",
  job_queued: "event-tint-job",
  job_done: "event-tint-info",
  listener_new: "event-tint-success",
  listener_removed: "event-tint-error",
  connected: "event-tint-success",
  disconnected: "event-tint-error",
  error: "event-tint-error",
  job_cancelled: "event-tint-error",
};

export function EventLog() {
  const { events, clearEvents } = useEventStore();
  const { activeTab, setActiveTab, processTabs, removeProcessTab, netstatTabs, removeNetstatTab, serviceTabs, removeServiceTab, scheduledTaskTabs, removeScheduledTaskTab, privilegeTabs, removePrivilegeTab, fileBrowserTabs, removeFileBrowserTab, samDumpTabs, removeSamDumpTab, snafflerTabs, removeSnafflerTab } = useActionTabStore();
  const { addToast } = useToastStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events]);

  useEffect(() => {
    if (activeTab === "log") {
      bottomRef.current?.scrollIntoView({ behavior: "instant" });
    }
  }, [activeTab]);

  // Ctrl+L to clear
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "l") {
        e.preventDefault();
        clearEvents();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [clearEvents]);

  const handleCopyLastOutput = useCallback(() => {
    const outputEvents: string[] = [];
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === "job_output") {
        outputEvents.unshift(events[i].message);
      } else if (outputEvents.length > 0) {
        break;
      }
    }
    if (outputEvents.length > 0) {
      navigator.clipboard?.writeText(outputEvents.join("\n"));
      addToast("Output copied to clipboard", "success");
    }
  }, [events]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; eventIndex: number } | null>(null);

  const handleOutputContextMenu = useCallback((e: React.MouseEvent, eventIndex: number) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, eventIndex });
  }, []);

  const handleCopyOutputGroup = useCallback(() => {
    if (contextMenu == null) return;
    const idx = contextMenu.eventIndex;
    // Find contiguous job_output block around the clicked event
    let start = idx;
    while (start > 0 && events[start - 1].type === "job_output") start--;
    let end = idx;
    while (end < events.length - 1 && events[end + 1].type === "job_output") end++;
    // Collect output lines (skip the "$ command" prompt line)
    const lines: string[] = [];
    for (let i = start; i <= end; i++) {
      if (!events[i].message.startsWith("$ ")) {
        lines.push(events[i].message);
      }
    }
    if (lines.length > 0) {
      navigator.clipboard?.writeText(lines.join("\n"));
      addToast("Output copied to clipboard", "success");
    }
    setContextMenu(null);
  }, [contextMenu, events, addToast]);

  const procEntries = Object.entries(processTabs);
  const netstatEntries = Object.entries(netstatTabs);
  const serviceEntries = Object.entries(serviceTabs);
  const schtaskEntries = Object.entries(scheduledTaskTabs);
  const privilegeEntries = Object.entries(privilegeTabs);
  const fileBrowserEntries = Object.keys(fileBrowserTabs);
  const samDumpEntries = Object.entries(samDumpTabs);
  const snafflerEntries = Object.entries(snafflerTabs);
  // Figure out which agent tab is active (if any)
  const activeProcAgentId = activeTab.startsWith("proc:") ? activeTab.slice(5) : null;
  const activeNetstatAgentId = activeTab.startsWith("netstat:") ? activeTab.slice(8) : null;
  const activeServiceAgentId = activeTab.startsWith("svc:") ? activeTab.slice(4) : null;
  const activeSchtaskAgentId = activeTab.startsWith("schtask:") ? activeTab.slice(8) : null;
  const activePrivAgentId = activeTab.startsWith("priv:") ? activeTab.slice(5) : null;
  const activeFileBrowserAgentId = activeTab.startsWith("files:") ? activeTab.slice(6) : null;
  const activeSamDumpAgentId = activeTab.startsWith("samdump:") ? activeTab.slice(8) : null;
  const activeSnafflerScanId = activeTab.startsWith("snaffler:") ? activeTab.slice(9) : null;

  return (
    <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Tab bar */}
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b shrink-0"
        style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-surface)" }}
      >
        <div className="flex items-center gap-1 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
          {/* Event Log tab — always present */}
          <button
            className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase px-1.5 py-0.5 shrink-0"
            style={{
              color: activeTab === "log" ? "var(--accent)" : "var(--text-muted)",
              textShadow: activeTab === "log" ? "0 0 8px var(--accent-glow)" : undefined,
            }}
            onClick={() => setActiveTab("log")}
          >
            <ScrollText size={12} />
            Event Log
          </button>

          {/* Per-agent process tabs */}
          {procEntries.map(([agentId, result]) => {
            const tabId = processTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={agentId} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <List size={12} />
                  Processes {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeProcessTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent netstat tabs */}
          {netstatEntries.map(([agentId, result]) => {
            const tabId = netstatTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={`netstat-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <Network size={12} />
                  Netstat {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeNetstatTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent service tabs */}
          {serviceEntries.map(([agentId, result]) => {
            const tabId = serviceTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={`svc-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <Cog size={12} />
                  Services {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeServiceTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent scheduled task tabs */}
          {schtaskEntries.map(([agentId, result]) => {
            const tabId = scheduledTaskTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={`schtask-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <CalendarClock size={12} />
                  Tasks {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeScheduledTaskTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent privilege tabs */}
          {privilegeEntries.map(([agentId, result]) => {
            const tabId = privilegeTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={`priv-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <Shield size={12} />
                  Privileges {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removePrivilegeTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent file browser tabs */}
          {fileBrowserEntries.map((agentId) => {
            const tabId = fileBrowserTabId(agentId);
            const isActive = activeTab === tabId;
            const browser = fileBrowserTabs[agentId];
            const label = browser?.currentPath ? agentId.slice(0, 8) : agentId.slice(0, 8);
            return (
              <div key={`files-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <FolderOpen size={12} />
                  Files {label}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFileBrowserTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-agent SAM dump tabs */}
          {samDumpEntries.map(([agentId, result]) => {
            const tabId = samDumpTabId(agentId);
            const isActive = activeTab === tabId;
            return (
              <div key={`samdump-${agentId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <Database size={12} />
                  Hashes {result.agentLabel}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeSamDumpTab(agentId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

          {/* Per-scan Snaffler tabs */}
          {snafflerEntries.map(([scanId, result]) => {
            const tabId = snafflerTabId(scanId);
            const isActive = activeTab === tabId;
            return (
              <div key={`snaffler-${scanId}`} className="flex items-center shrink-0">
                <button
                  className="flex items-center gap-1.5 text-[11px] font-semibold font-mono tracking-wider uppercase pl-1.5 pr-0.5 py-0.5"
                  style={{
                    color: isActive ? "var(--accent)" : "var(--text-muted)",
                    textShadow: isActive ? "0 0 8px var(--accent-glow)" : undefined,
                  }}
                  onClick={() => setActiveTab(tabId)}
                >
                  <Search size={12} />
                  {result.agentLabel} {result.scanPath}
                  {result.scanning && <Loader2 size={10} className="animate-spin" />}
                  {!result.scanning && result.entries.length > 0 && (
                    <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>
                      ({result.entries.length})
                    </span>
                  )}
                </button>
                <button
                  className="p-0.5 btn-ghost"
                  style={{
                    color: "var(--text-muted)",
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeSnafflerTab(scanId);
                  }}
                  title="Close tab"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}

        </div>

        {/* Right-side buttons — only for event log tab */}
        {activeTab === "log" && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              className="p-1 rounded btn-ghost"
              onClick={handleCopyLastOutput}
              title="Copy last output"
            >
              <Copy size={12} style={{ color: "var(--text-muted)" }} />
            </button>
            <button
              className="text-[11px] px-2 py-0.5 rounded btn-ghost flex items-center gap-1.5"
              style={{ color: "var(--text-muted)" }}
              onClick={clearEvents}
              title="Clear (Ctrl+L)"
            >
              Clear
              <kbd
                className="text-[9px] px-1 py-px rounded"
                style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-muted)" }}
              >
                ^L
              </kbd>
            </button>
          </div>
        )}
      </div>

      {/* Tab content */}
      {activeProcAgentId ? (
        <ProcessesPanel agentId={activeProcAgentId} />
      ) : activeNetstatAgentId ? (
        <NetstatPanel agentId={activeNetstatAgentId} />
      ) : activeServiceAgentId ? (
        <ServicesPanel agentId={activeServiceAgentId} />
      ) : activeSchtaskAgentId ? (
        <ScheduledTasksPanel agentId={activeSchtaskAgentId} />
      ) : activePrivAgentId ? (
        <PrivilegesPanel agentId={activePrivAgentId} />
      ) : activeFileBrowserAgentId ? (
        <FileBrowserPanel agentId={activeFileBrowserAgentId} />
      ) : activeSamDumpAgentId ? (
        <SamDumpPanel agentId={activeSamDumpAgentId} />
      ) : activeSnafflerScanId ? (
        <SnafflerPanel scanId={activeSnafflerScanId} />
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-1.5 font-mono">
          {events.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <div className="flex items-center gap-1 font-mono text-sm" style={{ color: "var(--text-muted)" }}>
                <span style={{ opacity: 0.4 }}>root@paradigm:~$</span>
                <span className="terminal-cursor" />
              </div>
              <span className="text-xs font-mono text-shimmer tracking-wider">
                WAITING FOR EVENTS
              </span>
            </div>
          ) : (
            events.map((event, eventIndex) =>
              event.type === "job_output" ? (
                <div
                  key={event.id}
                  className={`text-xs event-row ${
                    event.message.startsWith("$ ")
                      ? ""
                      : (event.data as { ok?: boolean })?.ok !== false
                        ? "job-output-block"
                        : "job-output-block-error"
                  }`}
                  style={{ paddingLeft: event.message.startsWith("$ ") ? "12px" : undefined }}
                  onContextMenu={(e) => handleOutputContextMenu(e, eventIndex)}
                >
                  <pre
                    className="whitespace-pre-wrap break-all m-0 leading-relaxed"
                    style={{
                      color: (event.data as { ok?: boolean })?.ok !== false
                        ? event.message.startsWith("$ ")
                          ? "var(--accent)"
                          : "var(--text-primary)"
                        : "var(--error)",
                      textShadow: event.message.startsWith("$ ") ? "0 0 6px var(--accent-glow)" : undefined,
                    }}
                  >
                    {event.message}
                  </pre>
                </div>
              ) : event.type === "help" ? (
                <div key={event.id} className="text-xs pl-3 py-1 event-row">
                  <pre
                    className="whitespace-pre-wrap m-0 leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {event.message}
                  </pre>
                </div>
              ) : (
                <div
                  key={event.id}
                  className={`text-xs py-0.5 flex gap-2 event-row leading-relaxed ${EVENT_TINT[event.type] || ""}`}
                  style={{
                    borderLeft: EVENT_BORDER[event.type]
                      ? `2px solid ${EVENT_BORDER[event.type]}`
                      : "2px solid transparent",
                    paddingLeft: "8px",
                  }}
                >
                  <span className="text-[11px] shrink-0 font-mono" style={{ color: "var(--text-muted)" }}>
                    {formatTime(event.timestamp)}
                  </span>
                  <span className="shrink-0 font-semibold event-tag" style={{ color: EVENT_COLORS[event.type] || "var(--text-secondary)" }}>
                    {EVENT_PREFIX[event.type] || "[?]"}
                  </span>
                  <span style={{ color: "var(--text-secondary)" }}>{event.message}</span>
                </div>
              ),
            )
          )}
          <div className="h-3" />
          <div ref={bottomRef} />
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={[
            { label: "Copy output", icon: <Copy size={12} />, onClick: handleCopyOutputGroup },
          ]}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

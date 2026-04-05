import React, { useState, useRef, useCallback, useMemo } from "react";
import { useAgentStore } from "../../stores/agents";
import { useListenerStore } from "../../stores/listeners";
import { useConnectionStore } from "../../stores/connection";
import { useEventStore } from "../../stores/events";
import { useJobStore } from "../../stores/jobs";
import { useCommandStore } from "../../stores/command";
import { useNavigationStore } from "../../stores/navigation";
import { usePayloadsStore } from "../../stores/payloads";
import { ParadigmClient } from "../../api/client";
import { dispatch, type CommandResult } from "./CommandHandler";
import { ChevronRight } from "lucide-react";

const COMMANDS = [
  "agents", "select", "delagent", "listeners", "listener create", "listener delete",
  "stager", "status", "help", "clear", "quit", "exit",
];

export function CommandInput() {
  const [input, setInput] = useState("");
  const [ghost, setGhost] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { agents, selectedAgentId, selectAgent } = useAgentStore();
  const { listeners } = useListenerStore();
  const { serverUrl, token } = useConnectionStore();
  const { addEvent, clearEvents } = useEventStore();
  const { addToHistory, navigateUp, navigateDown, resetIndex } = useCommandStore();

  const selectedAgent = agents.find((a) => a.id === selectedAgentId);
  const prompt = selectedAgent
    ? `${selectedAgent.username}@${selectedAgent.hostname}`
    : "paradigm";

  // Compute autocomplete ghost text
  const computeGhost = useCallback((value: string) => {
    if (!value) return "";
    const lower = value.toLowerCase();
    const match = COMMANDS.find((c) => c.startsWith(lower) && c !== lower);
    if (match) return match.slice(value.length);
    return "";
  }, []);

  const handleResult = useCallback(
    (result: CommandResult) => {
      if (!result.success && result.message) {
        addEvent("error", result.message);
      } else if (result.message && result.action !== "noop") {
        addEvent(
          result.action === "help" ? "help" : "job_queued",
          result.message,
        );
      }

      if (result.action === "navigate_payloads" && result.data) {
        const { listenerId } = result.data as { listenerId: string };
        usePayloadsStore.getState().setSelectedListenerId(listenerId);
        useNavigationStore.getState().setActiveMainTab("payloads");
      }
    },
    [addEvent],
  );

  const handleSubmit = useCallback(async () => {
    const cmd = input.trim();
    if (!cmd) return;

    addToHistory(cmd);
    setInput("");
    setGhost("");

    const client = new ParadigmClient(serverUrl, token);
    const result = dispatch(cmd, {
      client,
      agents,
      listeners,
      selectedAgentId,
      selectAgent,
    });

    const resolved = result instanceof Promise ? await result : result;
    if (resolved.action === "clear") {
      clearEvents();
      return;
    }
    handleResult(resolved);
  }, [input, serverUrl, token, agents, listeners, selectedAgentId, selectAgent, addToHistory, handleResult, clearEvents]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        handleSubmit();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const cmd = navigateUp();
        setInput(cmd);
        setGhost("");
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const cmd = navigateDown();
        setInput(cmd);
        setGhost("");
      } else if (e.key === "Tab") {
        e.preventDefault();
        if (ghost) {
          const completed = input + ghost;
          setInput(completed);
          setGhost("");
        }
      }
    },
    [handleSubmit, navigateUp, navigateDown, ghost, input],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setInput(value);
      setGhost(computeGhost(value));
      resetIndex();
    },
    [computeGhost, resetIndex],
  );

  return (
    <div
      className="flex items-center h-11 px-4 border-t shrink-0 gap-2"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border)",
        boxShadow: "0 -1px 3px rgba(0, 0, 0, 0.3)",
      }}
    >
      <div className="flex items-center gap-1 shrink-0">
        <ChevronRight size={14} className="prompt-breathe" style={{ color: "var(--accent)" }} />
        <span
          className="text-sm font-semibold font-mono text-glow"
          style={{ color: "var(--accent)" }}
        >
          {prompt}
        </span>
      </div>
      <div className="flex-1 relative">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent text-sm font-mono outline-none"
          style={{ color: "var(--text-primary)", caretColor: "var(--accent)" }}
          placeholder=""
          autoFocus
        />
        {/* Ghost autocomplete text */}
        {ghost && (
          <span
            className="absolute top-0 left-0 text-sm font-mono pointer-events-none"
            style={{ color: "var(--text-muted)", opacity: 0.4 }}
          >
            <span className="invisible">{input}</span>
            {ghost}
          </span>
        )}
      </div>
    </div>
  );
}

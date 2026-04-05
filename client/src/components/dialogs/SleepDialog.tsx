import React, { useState, useCallback, useRef, useEffect } from "react";
import { useConnectionStore } from "../../stores/connection";
import { useEventStore } from "../../stores/events";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import { Timer, X } from "lucide-react";
import type { Agent } from "../../api/types";

interface Props {
  agent: Agent;
  onClose: () => void;
}

export function SleepDialog({ agent, onClose }: Props) {
  const { serverUrl, token } = useConnectionStore();
  const { addEvent } = useEventStore();
  const { addToast } = useToastStore();
  const [seconds, setSeconds] = useState(agent.sleep != null ? String(agent.sleep) : "5");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  const handleSubmit = useCallback(async () => {
    const val = parseFloat(seconds);
    if (isNaN(val) || val < 0) {
      setErr("Enter a valid number of seconds (>= 0)");
      return;
    }

    setLoading(true);
    setErr(null);
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.enqueue(agent.id, `__sleep__ ${val}`);
      addEvent("job_queued", `Sleep timer set to ${val}s for ${agent.username}@${agent.hostname}`);
      addToast(`Sleep set to ${val}s`, "success");
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [serverUrl, token, agent, seconds, addEvent, addToast, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleSubmit();
    },
    [handleSubmit],
  );

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-72 p-6 dialog-rise" onKeyDown={handleKeyDown}>
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <Timer size={16} style={{ color: "var(--accent)" }} />
            <h2 className="text-sm font-semibold font-mono tracking-wide" style={{ color: "var(--accent)" }}>
              Sleep Timer
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded btn-ghost">
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        <p className="text-[11px] mb-3 font-mono" style={{ color: "var(--text-muted)" }}>
          {agent.username}@{agent.hostname}
        </p>

        {/* Required field */}
        <div
          className="rounded-lg p-3 mb-4"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Interval (seconds)<span style={{ color: "var(--accent)" }}> *</span>
            </label>
            <input
              ref={inputRef}
              type="number"
              min="0"
              step="any"
              value={seconds}
              onChange={(e) => setSeconds(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              placeholder="5"
              autoFocus
            />
          </div>
        </div>

        {/* Error */}
        {err && (
          <p className="text-xs mb-3 px-1 font-mono" style={{ color: "var(--error)" }}>
            {err}
          </p>
        )}

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="px-6 py-2 rounded-lg text-xs font-mono font-semibold btn-primary"
          >
            {loading ? "Setting..." : "Set Sleep"}
          </button>
        </div>
      </div>
    </div>
  );
}

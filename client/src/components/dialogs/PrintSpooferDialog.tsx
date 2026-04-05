import React, { useState, useCallback, useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

export interface PrintSpooferConfig {
  method: "memory" | "disk";
  listenerId: string;
  pipeName: string;
  tempDir: string;
  timeout: number;
}

interface Props {
  listeners: { id: string; name: string }[];
  defaultListenerId: string;
  onConfirm: (config: PrintSpooferConfig) => void;
  onClose: () => void;
}

const WARNINGS = [
  "Requires SeImpersonatePrivilege (Enabled, not just present)",
  "Requires Print Spooler service running on target",
  "Creates a named pipe and coerces SYSTEM to connect",
  "Spawns a new process as NT AUTHORITY\\SYSTEM",
  "In-memory method loads .NET assembly reflectively (no EXE on disk)",
];

const DEFAULT_TEMP_DIR = "C:\\Windows\\Temp";
const DEFAULT_TIMEOUT = 120;

function randomPipeName(): string {
  const hex = Math.random().toString(16).substring(2, 10);
  return `\\\\.\\pipe\\${hex}\\pipe\\spoolss`;
}

export function PrintSpooferDialog({ listeners, defaultListenerId, onConfirm, onClose }: Props) {
  const [method, setMethod] = useState<"memory" | "disk">("memory");
  const [listenerId, setListenerId] = useState(defaultListenerId);
  const [pipeName, setPipeName] = useState(randomPipeName);
  const [tempDir, setTempDir] = useState(DEFAULT_TEMP_DIR);
  const [timeout, setTimeout_] = useState(String(DEFAULT_TIMEOUT));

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

  const handleSubmit = useCallback(() => {
    const t = parseInt(timeout, 10);
    const timeoutSec = isNaN(t) || t <= 0 ? DEFAULT_TIMEOUT : t;
    onConfirm({
      method,
      listenerId,
      pipeName: pipeName.trim() || randomPipeName(),
      tempDir: tempDir.trim() || DEFAULT_TEMP_DIR,
      timeout: timeoutSec,
    });
  }, [method, listenerId, pipeName, tempDir, timeout, onConfirm]);

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-[30rem] p-6 dialog-rise">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} style={{ color: "var(--warning)" }} />
            <h2 className="text-sm font-semibold" style={{ color: "var(--warning)" }}>
              Privilege Escalation — PrintSpoofer
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded btn-ghost">
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        <ul className="space-y-1.5 mb-4">
          {WARNINGS.map((w, i) => (
            <li
              key={i}
              className="flex items-start gap-2 text-xs font-mono"
              style={{ color: "var(--text-secondary)" }}
            >
              <span style={{ color: "var(--warning)", opacity: 0.7 }}>&#x2022;</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>

        <div
          className="rounded-lg p-3 mb-4 flex flex-col gap-3"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          {/* Method */}
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Method
            </label>
            <div className="flex gap-2">
              {(["memory", "disk"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMethod(m)}
                  className="flex-1 px-3 py-1.5 rounded-md text-xs font-mono transition-colors"
                  style={{
                    backgroundColor: method === m ? "rgba(0, 243, 255, 0.15)" : "transparent",
                    border: `1px solid ${method === m ? "var(--accent)" : "var(--border)"}`,
                    color: method === m ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  {m === "memory" ? "In-memory (IEX)" : "On-disk (EXE)"}
                </button>
              ))}
            </div>
          </div>

          {/* Listener / payload */}
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Payload (stager from listener)
            </label>
            <select
              value={listenerId}
              onChange={(e) => setListenerId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
            >
              {listeners.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
            <span className="text-[9px] mt-1 block" style={{ color: "var(--text-muted)", opacity: 0.7 }}>
              SYSTEM process will execute the encoded stager from this listener
            </span>
          </div>

          {/* Pipe name */}
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Named pipe
            </label>
            <input
              type="text"
              value={pipeName}
              onChange={(e) => setPipeName(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
            />
            <span className="text-[9px] mt-1 block" style={{ color: "var(--text-muted)", opacity: 0.7 }}>
              Randomized per run — must end with \pipe\spoolss for MS-RPRN coercion
            </span>
          </div>

          {/* Temp dir + timeout */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                className="block text-[10px] font-medium uppercase tracking-wider mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Temp directory
              </label>
              <input
                type="text"
                value={tempDir}
                onChange={(e) => setTempDir(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
                placeholder={DEFAULT_TEMP_DIR}
              />
            </div>
            <div>
              <label
                className="block text-[10px] font-medium uppercase tracking-wider mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Timeout (seconds)
              </label>
              <input
                type="number"
                min="10"
                value={timeout}
                onChange={(e) => setTimeout_(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
                placeholder={String(DEFAULT_TIMEOUT)}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            className="px-6 py-2.5 rounded-lg text-sm font-mono font-semibold whitespace-nowrap"
            style={{
              backgroundColor: "var(--warning)",
              color: "var(--bg-primary)",
            }}
          >
            Escalate
          </button>
        </div>
      </div>
    </div>
  );
}

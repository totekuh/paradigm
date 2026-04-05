import React, { useState, useCallback, useRef, useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

interface Props {
  onConfirm: (tempDir: string, timeout: number) => void;
  onClose: () => void;
}

const WARNINGS = [
  "Writes 3 registry hive files to disk",
  "Runs reg.exe save — logged by Sysmon and EDR",
  "Transfers hive data over the network",
  "High-risk action that may trigger endpoint security alerts",
];

const DEFAULT_TEMP_DIR = "C:\\Windows\\Temp";
const DEFAULT_TIMEOUT = 120;

export function DumpHashesDialog({ onConfirm, onClose }: Props) {
  const [tempDir, setTempDir] = useState(DEFAULT_TEMP_DIR);
  const [timeout, setTimeout_] = useState(String(DEFAULT_TIMEOUT));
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

  const handleSubmit = useCallback(() => {
    const t = parseInt(timeout, 10);
    const timeoutSec = isNaN(t) || t <= 0 ? DEFAULT_TIMEOUT : t;
    onConfirm(tempDir.trim() || DEFAULT_TEMP_DIR, timeoutSec);
  }, [tempDir, timeout, onConfirm]);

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
      <div className="dialog-panel rounded-xl w-96 p-6 dialog-rise" onKeyDown={handleKeyDown}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} style={{ color: "var(--warning)" }} />
            <h2 className="text-sm font-semibold" style={{ color: "var(--warning)" }}>
              OPSEC Warning — Dump SAM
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
          className="rounded-lg p-3 mb-5 flex flex-col gap-3"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Temp directory (on target)
            </label>
            <input
              ref={inputRef}
              type="text"
              value={tempDir}
              onChange={(e) => setTempDir(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              placeholder={DEFAULT_TEMP_DIR}
              autoFocus
            />
            <span className="text-[9px] mt-1 block" style={{ color: "var(--text-muted)", opacity: 0.7 }}>
              Where registry hive files are temporarily written on the agent
            </span>
          </div>
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Job timeout (seconds)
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
            Dump SAM
          </button>
        </div>
      </div>
    </div>
  );
}

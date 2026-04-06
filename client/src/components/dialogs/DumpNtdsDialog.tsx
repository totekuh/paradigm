import React, { useState, useCallback, useRef, useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import { DEFAULT_NTDS_DUMP_CMD } from "../../stores/actionTabs";

interface Props {
  onConfirm: (dumpCmd: string, tempDir: string, timeout: number) => void;
  onClose: () => void;
}

const WARNINGS = [
  "Creates a Volume Shadow Copy — logged by event log",
  "Copies NTDS.dit and SYSTEM hive from shadow to disk",
  "Transfers AD database over the network (can be very large)",
  "Requires Domain Admin / SYSTEM on a Domain Controller",
  "Extremely high-risk action",
];

const DEFAULT_TEMP_DIR = "C:\\Windows\\Temp";
const DEFAULT_TIMEOUT = 1200;

export function DumpNtdsDialog({ onConfirm, onClose }: Props) {
  const [tempDir, setTempDir] = useState(DEFAULT_TEMP_DIR);
  const [dumpCmd, setDumpCmd] = useState(DEFAULT_NTDS_DUMP_CMD);
  const [timeout, setTimeout_] = useState(String(DEFAULT_TIMEOUT));
  const cmdRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    cmdRef.current?.select();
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
    onConfirm(dumpCmd.trim() || DEFAULT_NTDS_DUMP_CMD, tempDir.trim() || DEFAULT_TEMP_DIR, timeoutSec);
  }, [dumpCmd, tempDir, timeout, onConfirm]);

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-[28rem] p-6 dialog-rise">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} style={{ color: "var(--error)" }} />
            <h2 className="text-sm font-semibold" style={{ color: "var(--error)" }}>
              OPSEC Warning — Dump NTDS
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
              <span style={{ color: "var(--error)", opacity: 0.7 }}>&#x2022;</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>

        <div
          className="rounded-lg p-3 mb-4 flex flex-col gap-3"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Dump command
            </label>
            <textarea
              ref={cmdRef}
              value={dumpCmd}
              onChange={(e) => setDumpCmd(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field resize-none"
              rows={3}
              placeholder={DEFAULT_NTDS_DUMP_CMD}
              autoFocus
            />
            <span className="text-[9px] mt-1 block" style={{ color: "var(--text-muted)", opacity: 0.7 }}>
              {"{NTDS_PATH} = registry path, {NTDS} = temp ntds.dit, {SYSTEM} = temp SYSTEM hive"}
            </span>
          </div>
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
              backgroundColor: "var(--error)",
              color: "var(--bg-primary)",
            }}
          >
            Dump NTDS
          </button>
        </div>
      </div>
    </div>
  );
}

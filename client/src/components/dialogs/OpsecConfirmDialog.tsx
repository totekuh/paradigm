import React, { useCallback, useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

interface Props {
  title: string;
  warnings: string[];
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function OpsecConfirmDialog({ title, warnings, confirmLabel, onConfirm, onClose }: Props) {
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

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-96 p-6 dialog-rise">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} style={{ color: "var(--warning)" }} />
            <h2 className="text-sm font-semibold" style={{ color: "var(--warning)" }}>
              {title}
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded btn-ghost">
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        <ul className="space-y-1.5 mb-5">
          {warnings.map((w, i) => (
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

        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onClose();
              onConfirm();
            }}
            className="px-6 py-2.5 rounded-lg text-sm font-mono font-semibold whitespace-nowrap"
            style={{
              backgroundColor: "var(--warning)",
              color: "var(--bg-primary)",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

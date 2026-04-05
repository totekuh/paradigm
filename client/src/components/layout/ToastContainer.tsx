import { useToastStore } from "../../stores/toast";
import { X, CheckCircle, AlertCircle, Info } from "lucide-react";

const ICON_MAP = {
  success: CheckCircle,
  error: AlertCircle,
  info: Info,
};

const COLOR_MAP: Record<string, string> = {
  success: "var(--success)",
  error: "var(--error)",
  info: "var(--accent)",
};

const BG_MAP: Record<string, string> = {
  success: "var(--success-dim)",
  error: "var(--error-dim)",
  info: "var(--info-dim)",
};

export function ToastContainer() {
  const { toasts, removeToast } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-16 right-4 z-[10000] flex flex-col gap-3 pointer-events-none">
      {toasts.map((toast) => {
        const Icon = ICON_MAP[toast.type];
        const color = COLOR_MAP[toast.type];
        const bg = BG_MAP[toast.type];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg font-mono ${toast.exiting ? "toast-slide-out" : "toast-slide-in"}`}
            style={{
              backgroundColor: "var(--bg-surface)",
              border: `1px solid ${color}44`,
              borderLeft: `3px solid ${color}`,
              boxShadow: `0 8px 32px rgba(0,0,0,0.6), 0 0 20px ${color}18, inset 0 1px 0 rgba(255,255,255,0.03)`,
              maxWidth: "420px",
              minWidth: "280px",
              padding: "12px 14px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            {/* Background tint */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: `linear-gradient(135deg, ${bg}, transparent 60%)`,
                pointerEvents: "none",
              }}
            />
            {/* Content */}
            <div
              className="shrink-0 mt-0.5"
              style={{ filter: `drop-shadow(0 0 4px ${color}66)`, position: "relative" }}
            >
              <Icon size={18} style={{ color }} />
            </div>
            <span
              className="flex-1 text-sm leading-snug"
              style={{ color: "var(--text-primary)", position: "relative" }}
            >
              {toast.message}
            </span>
            <button
              className="p-0.5 rounded btn-ghost shrink-0 mt-0.5"
              onClick={() => removeToast(toast.id)}
              style={{ position: "relative" }}
            >
              <X size={14} style={{ color: "var(--text-muted)" }} />
            </button>
            {/* Bottom accent line */}
            <div
              className="toast-progress"
              style={{
                position: "absolute",
                bottom: 0,
                left: 0,
                right: 0,
                height: "2px",
                background: `linear-gradient(90deg, ${color}, transparent)`,
                opacity: 0.5,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

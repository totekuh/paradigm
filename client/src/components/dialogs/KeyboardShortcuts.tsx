import { useEffect } from "react";
import { X } from "lucide-react";

interface ShortcutGroup {
  title: string;
  shortcuts: { keys: string[]; description: string }[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      { keys: ["?"], description: "Show keyboard shortcuts" },
      { keys: ["Ctrl", "L"], description: "Clear event log" },
      { keys: ["Esc"], description: "Close dialog / deselect" },
    ],
  },
  {
    title: "Command Input",
    shortcuts: [
      { keys: ["Enter"], description: "Execute command" },
      { keys: ["\u2191"], description: "Previous command in history" },
      { keys: ["\u2193"], description: "Next command in history" },
      { keys: ["Tab"], description: "Autocomplete command" },
    ],
  },
  {
    title: "Navigation",
    shortcuts: [
      { keys: ["1"], description: "Switch to Agents tab" },
      { keys: ["2"], description: "Switch to Listeners tab" },
      { keys: ["3"], description: "Switch to Payloads tab" },
      { keys: ["4"], description: "Switch to Chat tab" },
      { keys: ["5"], description: "Switch to Scripts tab" },
    ],
  },
];

interface Props {
  onClose: () => void;
}

export function KeyboardShortcuts({ onClose }: Props) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[10002] flex items-center justify-center dialog-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="dialog-panel rounded-xl p-0 w-full max-w-md context-menu-in">
        <div
          className="flex items-center justify-between px-5 py-3 border-b"
          style={{ borderColor: "var(--border)" }}
        >
          <span
            className="text-sm font-semibold tracking-wide font-mono"
            style={{ color: "var(--accent)" }}
          >
            Keyboard Shortcuts
          </span>
          <button className="p-1 rounded btn-ghost" onClick={onClose}>
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <div
                className="text-[10px] font-semibold uppercase tracking-widest mb-2"
                style={{ color: "var(--text-muted)" }}
              >
                {group.title}
              </div>
              <div className="space-y-1.5">
                {group.shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.description}
                    className="flex items-center justify-between text-xs"
                  >
                    <span style={{ color: "var(--text-secondary)" }}>
                      {shortcut.description}
                    </span>
                    <div className="flex items-center gap-1">
                      {shortcut.keys.map((key, i) => (
                        <span key={i}>
                          <kbd
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono"
                            style={{
                              backgroundColor: "var(--bg-primary)",
                              border: "1px solid var(--border-bright)",
                              color: "var(--text-primary)",
                            }}
                          >
                            {key}
                          </kbd>
                          {i < shortcut.keys.length - 1 && (
                            <span className="mx-0.5 text-[10px]" style={{ color: "var(--text-muted)" }}>+</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div
          className="px-5 py-2.5 border-t text-center"
          style={{ borderColor: "var(--border)" }}
        >
          <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
            Press <kbd className="px-1 py-px rounded text-[9px]" style={{ backgroundColor: "var(--bg-primary)", border: "1px solid var(--border-bright)" }}>?</kbd> or <kbd className="px-1 py-px rounded text-[9px]" style={{ backgroundColor: "var(--bg-primary)", border: "1px solid var(--border-bright)" }}>Esc</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
}

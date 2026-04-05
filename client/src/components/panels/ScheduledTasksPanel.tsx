import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, type ScheduledTaskEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { CalendarClock, Copy, Search } from "lucide-react";

// Flag tasks running as SYSTEM or with suspicious paths
const SUSPECT_PATHS = [
  "\\temp\\",
  "\\tmp\\",
  "\\appdata\\local\\temp\\",
  "\\public\\",
  "\\programdata\\",
];

function isSuspiciousTask(entry: ScheduledTaskEntry): boolean {
  const cmd = entry.command.toLowerCase();
  if (SUSPECT_PATHS.some((p) => cmd.includes(p))) return true;
  // Non-Microsoft tasks running as SYSTEM
  const user = entry.runAsUser.toLowerCase();
  if ((user.includes("system") || user === "localsystem") && !entry.taskName.startsWith("\\Microsoft\\")) return true;
  return false;
}

const COLUMNS = [
  { key: "taskName", label: "Task Name", minWidth: 80, defaultWidth: 260, align: "left" as const },
  { key: "status", label: "Status", minWidth: 50, defaultWidth: 80, align: "left" as const },
  { key: "nextRun", label: "Next Run", minWidth: 60, defaultWidth: 140, align: "left" as const },
  { key: "runAsUser", label: "Run As", minWidth: 60, defaultWidth: 140, align: "left" as const },
  { key: "command", label: "Command", minWidth: 100, defaultWidth: 340, align: "left" as const },
] as const;

function ColResizeHandle({ onResize }: { onResize: (delta: number) => void }) {
  const dragging = useRef(false);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragging.current = true;
      const startX = e.clientX;

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        onResize(ev.clientX - startX);
      };

      const onMouseUp = (ev: MouseEvent) => {
        dragging.current = false;
        onResize(ev.clientX - startX);
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [onResize],
  );

  return (
    <div
      onMouseDown={onMouseDown}
      style={{
        position: "absolute",
        right: 0,
        top: 0,
        bottom: 0,
        width: "5px",
        cursor: "col-resize",
        zIndex: 1,
      }}
      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--border-bright)")}
      onMouseLeave={(e) => {
        if (!dragging.current) e.currentTarget.style.backgroundColor = "";
      }}
    />
  );
}

interface ScheduledTasksPanelProps {
  agentId: string;
}

export function ScheduledTasksPanel({ agentId }: ScheduledTasksPanelProps) {
  const { scheduledTaskTabs, removeScheduledTaskTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);

  const result = scheduledTaskTabs[agentId];

  const filtered = useMemo<ScheduledTaskEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) =>
        e.taskName.toLowerCase().includes(lower) ||
        e.status.toLowerCase().includes(lower) ||
        e.command.toLowerCase().includes(lower) ||
        e.runAsUser.toLowerCase().includes(lower) ||
        e.nextRun.toLowerCase().includes(lower),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Scheduled tasks copied to clipboard", "success");
    }
  }, [result, addToast]);

  const handleCopyTable = useCallback(() => {
    if (!result) return;
    const header = "Task Name\tStatus\tNext Run\tRun As\tCommand";
    const lines = filtered.map((e) => `${e.taskName}\t${e.status}\t${e.nextRun}\t${e.runAsUser}\t${e.command}`);
    navigator.clipboard?.writeText([header, ...lines].join("\n"));
    addToast(`${lines.length} tasks copied`, "success");
  }, [result, filtered, addToast]);

  const makeResizeHandler = useCallback((colIdx: number) => {
    let snapshotted = false;
    return (delta: number) => {
      if (!snapshotted) {
        dragStart.current = [...colWidths];
        snapshotted = true;
      }
      setColWidths((prev) => {
        const base = dragStart.current.length ? dragStart.current : prev;
        const next = [...base];
        next[colIdx] = Math.max(COLUMNS[colIdx].minWidth, base[colIdx] + delta);
        return next;
      });
    };
  }, [colWidths]);

  const gridTemplate = colWidths.map((w, i) => i === colWidths.length - 1 ? `minmax(${w}px, 1fr)` : `${w}px`).join(" ");

  if (!result) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <CalendarClock size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No scheduled task results yet
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Result header */}
      <div
        className="flex items-center justify-between px-4 py-1 border-b shrink-0"
        style={{ borderColor: "var(--border)", position: "relative", zIndex: 1 }}
      >
        <div className="flex items-center gap-3">
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            {relativeTime(result.timestamp)} — {filter ? `${filtered.length}/` : ""}{result.entries.length} tasks
          </span>
          <div className="relative">
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter..."
              className="text-[11px] pl-2 pr-6 py-0.5 rounded outline-none"
              style={{
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
                border: "1px solid var(--border)",
                width: "140px",
              }}
            />
            <Search
              size={10}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="text-[11px] px-2 py-0.5 rounded btn-ghost flex items-center gap-1"
            style={{ color: "var(--text-muted)" }}
            onClick={handleCopyTable}
            title="Copy table as TSV"
          >
            <Copy size={10} style={{ color: "var(--text-muted)" }} />
            Copy
          </button>
          <button
            className="text-[11px] px-2 py-0.5 rounded btn-ghost"
            style={{ color: "var(--text-muted)" }}
            onClick={() => removeScheduledTaskTab(agentId)}
          >
            Close
          </button>
        </div>
      </div>

      {/* Table header */}
      <div
        className="grid px-4 py-1 text-[11px] font-medium uppercase tracking-wider border-b shrink-0"
        style={{ color: "var(--text-muted)", borderColor: "var(--border)", gridTemplateColumns: gridTemplate }}
      >
        {COLUMNS.map((col, i) => (
          <span
            key={col.key}
            className="relative select-none"
            style={{ textAlign: col.align }}
          >
            {col.label}
            {i < COLUMNS.length - 1 && <ColResizeHandle onResize={makeResizeHandler(i)} />}
          </span>
        ))}
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto font-mono">
        {filtered.map((entry, i) => {
          const suspect = isSuspiciousTask(entry);
          const isActive = entry.status === "Ready" || entry.status === "Running";
          const nameColor = suspect ? "var(--error)" : isActive ? "var(--text-primary)" : "var(--text-muted)";
          const dimColor = isActive ? "var(--text-primary)" : "var(--text-muted)";
          return (
            <div
              key={`${entry.taskName}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: gridTemplate,
                ...(suspect ? {
                  borderLeft: "2px solid var(--error)",
                  backgroundColor: "rgba(239, 68, 68, 0.06)",
                } : undefined),
              }}
            >
              <span className="truncate" style={{ color: nameColor, fontWeight: suspect ? 600 : undefined }} title={entry.taskName}>{entry.taskName}</span>
              <span style={{ color: dimColor }}>{entry.status || "—"}</span>
              <span className="truncate" style={{ color: dimColor }}>{entry.nextRun || "—"}</span>
              <span className="truncate" style={{ color: dimColor }} title={entry.runAsUser}>{entry.runAsUser || "—"}</span>
              <span className="truncate" style={{ color: dimColor }} title={entry.command}>{entry.command || "—"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

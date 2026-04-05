import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, type ProcessEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { List, Copy, Search } from "lucide-react";

// Exact process names that are flagged as defensive/security products
const THREAT_PROCESSES = new Set([
  "msmpeng.exe",
]);

// Substrings — if the process name contains any of these, flag it
const THREAT_SUBSTRINGS = [
  "cortex",
];

function isThreatProcess(name: string): boolean {
  const lower = name.toLowerCase();
  if (THREAT_PROCESSES.has(lower)) return true;
  return THREAT_SUBSTRINGS.some((s) => lower.includes(s));
}

// Column definitions
const COLUMNS = [
  { key: "name", label: "Name", minWidth: 60, defaultWidth: 200, align: "left" as const },
  { key: "pid", label: "PID", minWidth: 40, defaultWidth: 70, align: "left" as const },
  { key: "sessionName", label: "Session", minWidth: 50, defaultWidth: 80, align: "left" as const },
  { key: "user", label: "User", minWidth: 60, defaultWidth: 160, align: "left" as const },
  { key: "mem", label: "Mem", minWidth: 50, defaultWidth: 90, align: "right" as const },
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

interface ProcessesPanelProps {
  agentId: string;
}

export function ProcessesPanel({ agentId }: ProcessesPanelProps) {
  const { processTabs, removeProcessTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  // Snapshot widths at drag start so mousemove deltas are relative to the original
  const dragStart = useRef<number[]>([]);

  const result = processTabs[agentId];

  const filtered = useMemo<ProcessEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) => e.name.toLowerCase().includes(lower) || e.pid.includes(filter) || e.user.toLowerCase().includes(lower),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Process list copied to clipboard", "success");
    }
  }, [result, addToast]);

  const handleCopyTable = useCallback(() => {
    if (!result) return;
    const header = "Name\tPID\tSession\tUser\tMem";
    const lines = filtered.map((e) => `${e.name}\t${e.pid}\t${e.sessionName}\t${e.user}\t${e.mem}`);
    navigator.clipboard?.writeText([header, ...lines].join("\n"));
    addToast(`${lines.length} processes copied`, "success");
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

  const gridTemplate = colWidths.map((w) => `${w}px`).join(" ");

  if (!result) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <List size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No process results yet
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
            {relativeTime(result.timestamp)} — {filter ? `${filtered.length}/` : ""}{result.entries.length} processes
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
            onClick={() => removeProcessTab(agentId)}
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
          const threat = isThreatProcess(entry.name);
          const nameColor = threat ? "var(--error)" : "var(--text-secondary)";
          return (
            <div
              key={`${entry.pid}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: gridTemplate,
                ...(threat ? {
                  borderLeft: "2px solid var(--error)",
                  backgroundColor: "rgba(239, 68, 68, 0.06)",
                } : undefined),
              }}
            >
              <span className="truncate" style={{ color: nameColor, fontWeight: threat ? 600 : undefined }}>{entry.name}</span>
              <span style={{ color: "var(--text-muted)" }}>{entry.pid}</span>
              <span style={{ color: "var(--text-muted)" }}>{entry.sessionName}</span>
              <span className="truncate" style={{ color: "var(--text-muted)" }} title={entry.user}>{entry.user || "—"}</span>
              <span className="text-right" style={{ color: "var(--text-muted)" }}>{entry.mem}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

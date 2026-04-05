import React, { useCallback, useMemo, useState, useRef, useReducer } from "react";
import { useActionTabStore, type ServiceEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { Cog, Copy, Search } from "lucide-react";

// Services that are defensive / security products
const THREAT_SERVICES = new Set([
  "windefend",
  "msmpeng",
  "sense",           // Microsoft Defender for Endpoint
  "mssense",
]);

const THREAT_SUBSTRINGS = [
  "cortex",
  "crowdstrike",
  "csfalcon",
  "carbon",
  "sentinel",
  "cylance",
  "sophos",
  "eset",
  "malware",
  "antivirus",
];

function isThreatService(name: string): boolean {
  const lower = name.toLowerCase();
  if (THREAT_SERVICES.has(lower)) return true;
  return THREAT_SUBSTRINGS.some((s) => lower.includes(s));
}

const COLUMNS = [
  { key: "name", label: "Name", minWidth: 60, defaultWidth: 180, align: "left" as const },
  { key: "displayName", label: "Display Name", minWidth: 80, defaultWidth: 240, align: "left" as const },
  { key: "state", label: "State", minWidth: 50, defaultWidth: 80, align: "left" as const },
  { key: "pid", label: "PID", minWidth: 40, defaultWidth: 55, align: "left" as const },
  { key: "pathName", label: "Path", minWidth: 80, defaultWidth: 450, align: "left" as const },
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

interface ServicesPanelProps {
  agentId: string;
}

export function ServicesPanel({ agentId }: ServicesPanelProps) {
  const { serviceTabs, removeServiceTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);
  // Track which rows have their path expanded (by index)
  const [expandedPaths, togglePath] = useReducer(
    (state: Set<number>, idx: number) => {
      const next = new Set(state);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    },
    new Set<number>(),
  );

  const result = serviceTabs[agentId];

  const filtered = useMemo<ServiceEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) =>
        e.name.toLowerCase().includes(lower) ||
        e.displayName.toLowerCase().includes(lower) ||
        e.state.toLowerCase().includes(lower) ||
        e.pid.includes(filter) ||
        e.pathName.toLowerCase().includes(lower),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Service list copied to clipboard", "success");
    }
  }, [result, addToast]);

  const handleCopyTable = useCallback(() => {
    if (!result) return;
    const header = "Name\tDisplay Name\tState\tPID\tPath";
    const lines = filtered.map((e) => `${e.name}\t${e.displayName}\t${e.state}\t${e.pid}\t${e.pathName}`);
    navigator.clipboard?.writeText([header, ...lines].join("\n"));
    addToast(`${lines.length} services copied`, "success");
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
          <Cog size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No service results yet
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
        style={{ borderColor: "var(--border)", position: "relative", zIndex: 2 }}
      >
        <div className="flex items-center gap-3">
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            {relativeTime(result.timestamp)} — {filter ? `${filtered.length}/` : ""}{result.entries.length} services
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
            onClick={() => removeServiceTab(agentId)}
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
          const threat = isThreatService(entry.name);
          const isRunning = entry.state.toLowerCase() === "running";
          const nameColor = threat ? "var(--error)" : isRunning ? "var(--text-primary)" : "var(--text-secondary)";
          const dimColor = isRunning ? "var(--text-primary)" : "var(--text-muted)";
          const expanded = expandedPaths.has(i);
          return (
            <div
              key={`${entry.name}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: gridTemplate,
                alignItems: expanded ? "start" : undefined,
                ...(threat ? {
                  borderLeft: "2px solid var(--error)",
                  backgroundColor: "rgba(239, 68, 68, 0.06)",
                } : undefined),
              }}
            >
              <span className="truncate" style={{ color: nameColor, fontWeight: threat ? 600 : undefined }}>{entry.name}</span>
              <span className="truncate" style={{ color: dimColor }} title={entry.displayName}>{entry.displayName}</span>
              <span style={{ color: dimColor }}>{entry.state || "—"}</span>
              <span style={{ color: dimColor }}>{entry.pid || "—"}</span>
              <span
                className={expanded ? "break-all" : "truncate"}
                style={{ color: dimColor, cursor: entry.pathName ? "pointer" : undefined, whiteSpace: expanded ? "normal" : undefined }}
                title={expanded ? undefined : entry.pathName}
                onClick={() => entry.pathName && togglePath(i)}
              >
                {entry.pathName || "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

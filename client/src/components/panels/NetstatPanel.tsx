import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, type NetstatEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { Network, Copy, Search } from "lucide-react";

// Check if a foreign address is external (not RFC1918, not localhost, not wildcard)
function isExternalAddress(foreignAddr: string): boolean {
  const host = foreignAddr.split(":")[0];
  if (!host || host === "*" || host === "0.0.0.0") return false;
  if (host.startsWith("127.")) return false;
  if (host.startsWith("10.")) return false;
  if (host.startsWith("192.168.")) return false;
  if (host.startsWith("172.")) {
    const second = parseInt(host.split(".")[1], 10);
    if (second >= 16 && second <= 31) return false;
  }
  return true;
}

function isThreatConnection(entry: NetstatEntry): boolean {
  return entry.state === "ESTABLISHED" && isExternalAddress(entry.foreignAddress);
}

// Column definitions
const COLUMNS = [
  { key: "proto", label: "Proto", minWidth: 40, defaultWidth: 60, align: "left" as const },
  { key: "localAddress", label: "Local Address", minWidth: 80, defaultWidth: 180, align: "left" as const },
  { key: "foreignAddress", label: "Foreign Address", minWidth: 80, defaultWidth: 180, align: "left" as const },
  { key: "state", label: "State", minWidth: 60, defaultWidth: 110, align: "left" as const },
  { key: "pid", label: "PID", minWidth: 40, defaultWidth: 60, align: "left" as const },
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

interface NetstatPanelProps {
  agentId: string;
}

export function NetstatPanel({ agentId }: NetstatPanelProps) {
  const { netstatTabs, removeNetstatTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);

  const result = netstatTabs[agentId];

  const filtered = useMemo<NetstatEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) =>
        e.proto.toLowerCase().includes(lower) ||
        e.localAddress.toLowerCase().includes(lower) ||
        e.foreignAddress.toLowerCase().includes(lower) ||
        e.state.toLowerCase().includes(lower) ||
        e.pid.includes(filter),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Netstat output copied to clipboard", "success");
    }
  }, [result, addToast]);

  const handleCopyTable = useCallback(() => {
    if (!result) return;
    const header = "Proto\tLocal Address\tForeign Address\tState\tPID";
    const lines = filtered.map((e) => `${e.proto}\t${e.localAddress}\t${e.foreignAddress}\t${e.state}\t${e.pid}`);
    navigator.clipboard?.writeText([header, ...lines].join("\n"));
    addToast(`${lines.length} connections copied`, "success");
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
          <Network size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No netstat results yet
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
            {relativeTime(result.timestamp)} — {filter ? `${filtered.length}/` : ""}{result.entries.length} connections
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
            onClick={() => removeNetstatTab(agentId)}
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
          const threat = isThreatConnection(entry);
          return (
            <div
              key={`${entry.proto}-${entry.localAddress}-${entry.pid}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: gridTemplate,
                ...(threat ? {
                  borderLeft: "2px solid var(--error)",
                  backgroundColor: "rgba(239, 68, 68, 0.06)",
                } : undefined),
              }}
            >
              <span style={{ color: "var(--text-secondary)" }}>{entry.proto}</span>
              <span className="truncate" style={{ color: "var(--text-muted)" }}>{entry.localAddress}</span>
              <span className="truncate" style={{ color: threat ? "var(--error)" : "var(--text-muted)", fontWeight: threat ? 600 : undefined }}>{entry.foreignAddress}</span>
              <span style={{ color: entry.state === "ESTABLISHED" ? "var(--success)" : "var(--text-muted)" }}>{entry.state || "—"}</span>
              <span style={{ color: "var(--text-muted)" }}>{entry.pid}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

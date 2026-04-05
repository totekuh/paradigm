import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, type PrivilegeEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { Shield, Copy, Search } from "lucide-react";

// Dangerous privileges that enable privilege escalation / impersonation
const DANGEROUS_PRIVS = new Set([
  "SeDebugPrivilege",
  "SeImpersonatePrivilege",
  "SeAssignPrimaryTokenPrivilege",
  "SeBackupPrivilege",
  "SeRestorePrivilege",
  "SeLoadDriverPrivilege",
  "SeTakeOwnershipPrivilege",
  "SeTcbPrivilege",
]);

function isDangerousPrivilege(name: string): boolean {
  return DANGEROUS_PRIVS.has(name);
}

const COLUMNS = [
  { key: "name", label: "Privilege Name", minWidth: 80, defaultWidth: 260, align: "left" as const },
  { key: "description", label: "Description", minWidth: 100, defaultWidth: 340, align: "left" as const },
  { key: "state", label: "State", minWidth: 50, defaultWidth: 100, align: "left" as const },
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

interface PrivilegesPanelProps {
  agentId: string;
}

export function PrivilegesPanel({ agentId }: PrivilegesPanelProps) {
  const { privilegeTabs, removePrivilegeTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);

  const result = privilegeTabs[agentId];

  const filtered = useMemo<PrivilegeEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) =>
        e.name.toLowerCase().includes(lower) ||
        e.description.toLowerCase().includes(lower) ||
        e.state.toLowerCase().includes(lower),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Privileges copied to clipboard", "success");
    }
  }, [result, addToast]);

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

  // Description column (last) gets minmax(…, 1fr) to fill remaining space
  const gridTemplate = colWidths.map((w, i) => i === colWidths.length - 1 ? `minmax(${w}px, 1fr)` : `${w}px`).join(" ");

  if (!result) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <Shield size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No privilege results yet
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
            {relativeTime(result.timestamp)} — {filter ? `${filtered.length}/` : ""}{result.entries.length} privileges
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
            className="p-1 rounded btn-ghost"
            onClick={handleCopy}
            title="Copy raw output"
          >
            <Copy size={12} style={{ color: "var(--text-muted)" }} />
          </button>
          <button
            className="text-[11px] px-2 py-0.5 rounded btn-ghost"
            style={{ color: "var(--text-muted)" }}
            onClick={() => removePrivilegeTab(agentId)}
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
          const isEnabled = entry.state.trim().toLowerCase() === "enabled";
          const threat = isDangerousPrivilege(entry.name) && isEnabled;
          const rowColor = isEnabled ? "var(--text-primary)" : "var(--text-muted)";
          return (
            <div
              key={`${entry.name}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: gridTemplate,
                ...(threat ? {
                  borderLeft: "2px solid var(--error)",
                  backgroundColor: "rgba(239, 68, 68, 0.06)",
                } : undefined),
              }}
            >
              <span className="truncate" style={{ color: threat ? "var(--error)" : rowColor, fontWeight: threat ? 600 : 400 }} title={entry.name}>{entry.name}</span>
              <span className="truncate" style={{ color: rowColor }} title={entry.description}>{entry.description || "\u2014"}</span>
              <span style={{ color: rowColor }}>{entry.state || "\u2014"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

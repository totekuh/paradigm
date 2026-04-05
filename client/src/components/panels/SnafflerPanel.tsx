import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, buildDownloadCommand, type SnafflerFindingEntry } from "../../stores/actionTabs";
import { useConnectionStore } from "../../stores/connection";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import { Search, Copy, Download, Loader2, XCircle } from "lucide-react";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { cancelSnafflerScan } from "../../lib/snafflerScan";

// Triage colors by name (server returns UPPERCASE)
const TRIAGE_COLORS: Record<string, string> = {
  BLACK: "#ff4444",
  RED: "#f59e0b",
  YELLOW: "#eab308",
  GREEN: "#22c55e",
};

const TRIAGE_BG: Record<string, string> = {
  BLACK: "rgba(255, 68, 68, 0.15)",
  RED: "rgba(245, 158, 11, 0.12)",
  YELLOW: "rgba(234, 179, 8, 0.10)",
  GREEN: "rgba(34, 197, 94, 0.08)",
};

// Triage sort order (highest severity first)
const TRIAGE_ORDER: Record<string, number> = {
  BLACK: 0,
  RED: 1,
  YELLOW: 2,
  GREEN: 3,
};

const COLUMNS = [
  { key: "triage", label: "Triage", minWidth: 50, defaultWidth: 70, align: "left" as const },
  { key: "path", label: "Path", minWidth: 100, defaultWidth: 300, align: "left" as const },
  { key: "ruleName", label: "Rule", minWidth: 60, defaultWidth: 120, align: "left" as const },
  { key: "match", label: "Match", minWidth: 60, defaultWidth: 160, align: "left" as const },
  { key: "context", label: "Context", minWidth: 60, defaultWidth: 200, align: "left" as const },
  { key: "size", label: "Size", minWidth: 40, defaultWidth: 70, align: "right" as const },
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

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface SnafflerPanelProps {
  scanId: string;
}

export function SnafflerPanel({ scanId }: SnafflerPanelProps) {
  const { snafflerTabs, removeSnafflerTab } = useActionTabStore();
  const { addToast } = useToastStore();
  const { serverUrl, token } = useConnectionStore();

  const [filter, setFilter] = useState("");
  const [hiddenTriages, setHiddenTriages] = useState<Set<string>>(new Set());
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; entry: SnafflerFindingEntry } | null>(null);

  const result = snafflerTabs[scanId];

  const sorted = useMemo(() => {
    if (!result) return [];
    return [...result.entries].sort((a, b) => {
      const aOrder = TRIAGE_ORDER[a.triage] ?? 99;
      const bOrder = TRIAGE_ORDER[b.triage] ?? 99;
      return aOrder - bOrder;
    });
  }, [result]);

  const filtered = useMemo<SnafflerFindingEntry[]>(() => {
    let items = sorted;
    if (hiddenTriages.size > 0) {
      items = items.filter((e) => !hiddenTriages.has(e.triage));
    }
    if (filter) {
      const lower = filter.toLowerCase();
      items = items.filter(
        (e) =>
          e.path.toLowerCase().includes(lower) ||
          e.ruleName.toLowerCase().includes(lower) ||
          e.match.toLowerCase().includes(lower) ||
          e.context.toLowerCase().includes(lower) ||
          e.triage.toLowerCase().includes(lower),
      );
    }
    return items;
  }, [sorted, filter, hiddenTriages]);

  const triageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of sorted) {
      counts[e.triage] = (counts[e.triage] || 0) + 1;
    }
    return counts;
  }, [sorted]);

  const toggleTriage = useCallback((triage: string) => {
    setHiddenTriages((prev) => {
      const next = new Set(prev);
      if (next.has(triage)) next.delete(triage);
      else next.add(triage);
      return next;
    });
  }, []);

  const handleCopyTable = useCallback(() => {
    if (!result) return;
    const header = "Triage\tPath\tRule\tMatch\tContext\tSize";
    const lines = filtered.map(
      (e) => `${e.triage}\t${e.path}\t${e.ruleName}\t${e.match}\t${e.context}\t${e.size}`,
    );
    navigator.clipboard?.writeText([header, ...lines].join("\n"));
    addToast(`${lines.length} findings copied`, "success");
  }, [result, filtered, addToast]);

  const handleRowContextMenu = useCallback((e: React.MouseEvent, entry: SnafflerFindingEntry) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, entry });
  }, []);

  const handleDownload = useCallback(async (path: string, size: number) => {
    if (!result) return;
    const SIZE_LIMIT = 10 * 1024 * 1024;
    if (size > SIZE_LIMIT) {
      const sizeMB = (size / (1024 * 1024)).toFixed(1);
      if (!window.confirm(`File is ${sizeMB} MB. Download anyway?`)) return;
    }
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.enqueue(result.agentId, buildDownloadCommand(path));
      addToast("Download job queued", "success");
    } catch {
      addToast("Failed to queue download", "error");
    }
  }, [serverUrl, token, result, addToast]);

  const contextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!contextMenu) return [];
    const entry = contextMenu.entry;
    return [
      {
        label: "Download",
        icon: <Download size={12} />,
        onClick: () => handleDownload(entry.path, entry.size),
      },
      {
        label: "Copy path",
        icon: <Copy size={12} />,
        onClick: () => {
          navigator.clipboard?.writeText(entry.path);
          addToast("Path copied", "success");
        },
      },
      {
        label: "Copy match",
        icon: <Copy size={12} />,
        onClick: () => {
          navigator.clipboard?.writeText(entry.match);
          addToast("Match copied", "success");
        },
      },
      {
        label: "Copy row",
        icon: <Copy size={12} />,
        onClick: () => {
          const text = `${entry.triage}\t${entry.path}\t${entry.ruleName}\t${entry.match}\t${entry.context}\t${entry.size}`;
          navigator.clipboard?.writeText(text);
          addToast("Row copied", "success");
        },
      },
    ];
  }, [contextMenu, addToast, handleDownload]);

  const makeResizeHandler = useCallback(
    (colIdx: number) => {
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
    },
    [colWidths],
  );

  const gridTemplate = colWidths.map((w) => `${w}px`).join(" ");

  if (!result) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <Search size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No Snaffler results yet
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
            {result.scanPath}{result.scanDepth != null ? ` (depth ${result.scanDepth})` : ""}
            {" — "}
            {(filter || hiddenTriages.size > 0) ? `${filtered.length}/` : ""}
            {result.entries.length} findings
            {result.scanning && (
              <span className="inline-flex items-center gap-1 ml-2" style={{ color: "var(--accent)" }}>
                <Loader2 size={10} className="animate-spin" />
                Scanning...
              </span>
            )}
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
          <div className="flex items-center gap-2">
            {Object.keys(TRIAGE_ORDER).map((triage) => {
              const count = triageCounts[triage] || 0;
              const hidden = hiddenTriages.has(triage);
              const color = TRIAGE_COLORS[triage] || "var(--text-muted)";
              return (
                <label
                  key={triage}
                  className="flex items-center gap-1 cursor-pointer select-none text-[11px]"
                  style={{ color: hidden ? "var(--text-muted)" : color, opacity: hidden ? 0.4 : 1 }}
                >
                  <input
                    type="checkbox"
                    checked={!hidden}
                    onChange={() => toggleTriage(triage)}
                    className="accent-current"
                    style={{ width: 12, height: 12 }}
                  />
                  {triage} ({count})
                </label>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {result.scanning && (
            <button
              className="text-[11px] px-2 py-0.5 rounded btn-ghost flex items-center gap-1"
              style={{ color: "var(--error)" }}
              onClick={() => {
                const client = new ParadigmClient(serverUrl, token);
                cancelSnafflerScan(scanId, client);
              }}
              title="Cancel scan"
            >
              <XCircle size={10} />
              Cancel
            </button>
          )}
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
            onClick={() => removeSnafflerTab(scanId)}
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
        {filtered.length === 0 && !result.scanning ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2">
            <Search size={16} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {result.entries.length === 0 ? "No findings" : "No matches for filter"}
            </span>
          </div>
        ) : filtered.length === 0 && result.scanning ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2">
            <Loader2 size={16} className="animate-spin" style={{ color: "var(--accent)" }} />
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>Scanning...</span>
          </div>
        ) : (
          filtered.map((entry, i) => {
            const triageColor = TRIAGE_COLORS[entry.triage] || "var(--text-muted)";
            const triageBg = TRIAGE_BG[entry.triage] || "transparent";
            return (
              <div
                key={`${entry.path}-${i}`}
                className="grid px-4 py-0.5 text-xs row-accent-hover"
                style={{
                  gridTemplateColumns: gridTemplate,
                  borderLeft: `2px solid ${triageColor}`,
                  backgroundColor: triageBg,
                }}
                onContextMenu={(e) => handleRowContextMenu(e, entry)}
              >
                <span
                  className="font-semibold text-[10px] uppercase"
                  style={{ color: triageColor }}
                >
                  {entry.triage}
                </span>
                <span className="truncate" style={{ color: "var(--text-secondary)" }} title={entry.path}>
                  {entry.path}
                </span>
                <span className="truncate" style={{ color: "var(--text-muted)" }} title={entry.ruleName}>
                  {entry.ruleName}
                </span>
                <span className="truncate" style={{ color: "var(--text-primary)" }} title={entry.match}>
                  {entry.match}
                </span>
                <span className="truncate" style={{ color: "var(--text-muted)" }} title={entry.context}>
                  {entry.context}
                </span>
                <span className="text-right" style={{ color: "var(--text-muted)" }}>
                  {formatSize(entry.size)}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Context menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems()}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

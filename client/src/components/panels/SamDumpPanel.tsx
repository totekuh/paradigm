import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, type SamHashEntry, type Dcc2Entry, type LsaSecretEntry } from "../../stores/actionTabs";
import { useToastStore } from "../../stores/toast";
import { relativeTime } from "../../lib/utils";
import { Database, Copy, Search } from "lucide-react";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";

// Empty LM hash (no password or LM disabled)
const EMPTY_LM = "aad3b435b51404eeaad3b435b51404ee";
// Empty NT hash (blank password)
const EMPTY_NT = "31d6cfe0d16ae931b73c59d7e0c089c0";

const SAM_COLUMNS = [
  { key: "username", label: "Username", minWidth: 80, defaultWidth: 200, align: "left" as const },
  { key: "rid", label: "RID", minWidth: 40, defaultWidth: 70, align: "left" as const },
  { key: "lmHash", label: "LM Hash", minWidth: 100, defaultWidth: 280, align: "left" as const },
  { key: "ntHash", label: "NT Hash", minWidth: 100, defaultWidth: 280, align: "left" as const },
] as const;

const DCC2_COLUMNS = [
  { key: "domain", label: "Domain", minWidth: 80, defaultWidth: 220, align: "left" as const },
  { key: "username", label: "Username", minWidth: 80, defaultWidth: 200, align: "left" as const },
  { key: "hash", label: "DCC2 Hash", minWidth: 100, defaultWidth: 400, align: "left" as const },
] as const;

const HIGHLIGHT_USERS = ["administrator", "krbtgt"];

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

interface SamDumpPanelProps {
  agentId: string;
}

export function SamDumpPanel({ agentId }: SamDumpPanelProps) {
  const { samDumpTabs, removeSamDumpTab } = useActionTabStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [samColWidths, setSamColWidths] = useState<number[]>(() => SAM_COLUMNS.map((c) => c.defaultWidth));
  const [dcc2ColWidths, setDcc2ColWidths] = useState<number[]>(() => DCC2_COLUMNS.map((c) => c.defaultWidth));
  const samDragStart = useRef<number[]>([]);
  const dcc2DragStart = useRef<number[]>([]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    samEntry?: SamHashEntry;
    dcc2Entry?: Dcc2Entry;
    lsaValue?: { label: string; value: string; secretName: string };
  } | null>(null);

  const result = samDumpTabs[agentId];

  const filteredSam = useMemo<SamHashEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.entries;
    const lower = filter.toLowerCase();
    return result.entries.filter(
      (e) =>
        e.username.toLowerCase().includes(lower) ||
        e.rid.includes(lower) ||
        e.lmHash.includes(lower) ||
        e.ntHash.includes(lower),
    );
  }, [result, filter]);

  const filteredDcc2 = useMemo<Dcc2Entry[]>(() => {
    if (!result) return [];
    if (!filter) return result.dcc2Entries;
    const lower = filter.toLowerCase();
    return result.dcc2Entries.filter(
      (e) =>
        e.domain.toLowerCase().includes(lower) ||
        e.username.toLowerCase().includes(lower) ||
        e.hash.toLowerCase().includes(lower),
    );
  }, [result, filter]);

  const filteredLsa = useMemo<LsaSecretEntry[]>(() => {
    if (!result) return [];
    if (!filter) return result.lsaSecrets;
    const lower = filter.toLowerCase();
    return result.lsaSecrets.filter(
      (e) =>
        e.name.toLowerCase().includes(lower) ||
        e.type.includes(lower) ||
        e.values.some((v) => v.label.toLowerCase().includes(lower) || v.value.toLowerCase().includes(lower)),
    );
  }, [result, filter]);

  const handleCopy = useCallback(() => {
    if (result?.raw) {
      navigator.clipboard?.writeText(result.raw);
      addToast("Hash dump output copied to clipboard", "success");
    }
  }, [result, addToast]);

  const copySamSection = useCallback(() => {
    if (!result) return;
    const lines = result.entries.map((e) => `${e.username}:${e.rid}:${e.lmHash}:${e.ntHash}:::`);
    navigator.clipboard?.writeText(lines.join("\n"));
    addToast(`${lines.length} SAM hashes copied`, "success");
  }, [result, addToast]);

  const copyDcc2Section = useCallback(() => {
    if (!result) return;
    const lines = result.dcc2Entries.map((e) => `${e.domain}/${e.username}:${e.hash}`);
    navigator.clipboard?.writeText(lines.join("\n"));
    addToast(`${lines.length} cached creds copied`, "success");
  }, [result, addToast]);

  const copyLsaSection = useCallback(() => {
    if (!result) return;
    const lines: string[] = [];
    for (const secret of result.lsaSecrets) {
      lines.push(`[*] ${secret.name}`);
      for (const v of secret.values) {
        lines.push(`${v.label}:${v.value}`);
      }
    }
    navigator.clipboard?.writeText(lines.join("\n"));
    addToast(`${result.lsaSecrets.length} LSA secrets copied`, "success");
  }, [result, addToast]);

  const makeSamResizeHandler = useCallback((colIdx: number) => {
    let snapshotted = false;
    return (delta: number) => {
      if (!snapshotted) {
        samDragStart.current = [...samColWidths];
        snapshotted = true;
      }
      setSamColWidths((prev) => {
        const base = samDragStart.current.length ? samDragStart.current : prev;
        const next = [...base];
        next[colIdx] = Math.max(SAM_COLUMNS[colIdx].minWidth, base[colIdx] + delta);
        return next;
      });
    };
  }, [samColWidths]);

  const makeDcc2ResizeHandler = useCallback((colIdx: number) => {
    let snapshotted = false;
    return (delta: number) => {
      if (!snapshotted) {
        dcc2DragStart.current = [...dcc2ColWidths];
        snapshotted = true;
      }
      setDcc2ColWidths((prev) => {
        const base = dcc2DragStart.current.length ? dcc2DragStart.current : prev;
        const next = [...base];
        next[colIdx] = Math.max(DCC2_COLUMNS[colIdx].minWidth, base[colIdx] + delta);
        return next;
      });
    };
  }, [dcc2ColWidths]);

  const handleSamContextMenu = useCallback((e: React.MouseEvent, entry: SamHashEntry) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, samEntry: entry });
  }, []);

  const handleDcc2ContextMenu = useCallback((e: React.MouseEvent, entry: Dcc2Entry) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, dcc2Entry: entry });
  }, []);

  const handleLsaContextMenu = useCallback((e: React.MouseEvent, label: string, value: string, secretName: string) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, lsaValue: { label, value, secretName } });
  }, []);

  const contextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!contextMenu) return [];
    if (contextMenu.samEntry) {
      const entry = contextMenu.samEntry;
      return [
        {
          label: "Copy NT hash",
          icon: <Copy size={12} />,
          onClick: () => {
            navigator.clipboard?.writeText(entry.ntHash);
            addToast("NT hash copied", "success");
          },
        },
        {
          label: "Copy hash line",
          icon: <Copy size={12} />,
          onClick: () => {
            const line = `${entry.username}:${entry.rid}:${entry.lmHash}:${entry.ntHash}:::`;
            navigator.clipboard?.writeText(line);
            addToast("Hash line copied", "success");
          },
        },
      ];
    }
    if (contextMenu.dcc2Entry) {
      const entry = contextMenu.dcc2Entry;
      return [
        {
          label: "Copy DCC2 hash",
          icon: <Copy size={12} />,
          onClick: () => {
            navigator.clipboard?.writeText(entry.hash);
            addToast("DCC2 hash copied", "success");
          },
        },
        {
          label: "Copy hash line",
          icon: <Copy size={12} />,
          onClick: () => {
            const line = `${entry.domain}/${entry.username}:${entry.hash}`;
            navigator.clipboard?.writeText(line);
            addToast("Hash line copied", "success");
          },
        },
      ];
    }
    if (contextMenu.lsaValue) {
      const { label, value } = contextMenu.lsaValue;
      return [
        {
          label: `Copy ${label.toLowerCase()}`,
          icon: <Copy size={12} />,
          onClick: () => {
            navigator.clipboard?.writeText(value);
            addToast(`${label} copied`, "success");
          },
        },
      ];
    }
    return [];
  }, [contextMenu, addToast]);

  const samGridTemplate = samColWidths.map((w, i) => i === samColWidths.length - 1 ? `minmax(${w}px, 1fr)` : `${w}px`).join(" ");
  const dcc2GridTemplate = dcc2ColWidths.map((w, i) => i === dcc2ColWidths.length - 1 ? `minmax(${w}px, 1fr)` : `${w}px`).join(" ");

  const hasDcc2 = result && result.dcc2Entries.length > 0;
  const hasLsa = result && result.lsaSecrets.length > 0;

  const summaryParts: string[] = [];
  if (result) {
    summaryParts.push(`${result.entries.length} SAM hashes`);
    if (hasDcc2) summaryParts.push(`${result.dcc2Entries.length} cached creds`);
    if (hasLsa) summaryParts.push(`${result.lsaSecrets.length} LSA secrets`);
  }
  const summaryText = summaryParts.join(", ");

  if (!result) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <Database size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No hash dump results yet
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
            {relativeTime(result.timestamp)} — {filter ? `${filteredSam.length + filteredDcc2.length + filteredLsa.length} matching / ` : ""}{summaryText}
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
            onClick={() => removeSamDumpTab(agentId)}
          >
            Close
          </button>
        </div>
      </div>

      {/* Scrollable content area */}
      <div className="flex-1 overflow-y-auto font-mono">
        {/* LOCAL ACCOUNTS section */}
        <div
          className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.15em] px-4 py-1"
          style={{ color: "var(--text-muted)", backgroundColor: "var(--bg-surface)" }}
        >
          <span>Local Accounts</span>
          <button className="p-0.5 rounded btn-ghost" onClick={copySamSection} title="Copy SAM hashes">
            <Copy size={10} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        {/* SAM table header */}
        <div
          className="grid px-4 py-1 text-[11px] font-medium uppercase tracking-wider border-b shrink-0"
          style={{ color: "var(--text-muted)", borderColor: "var(--border)", gridTemplateColumns: samGridTemplate }}
        >
          {SAM_COLUMNS.map((col, i) => (
            <span
              key={col.key}
              className="relative select-none"
              style={{ textAlign: col.align }}
            >
              {col.label}
              {i < SAM_COLUMNS.length - 1 && <ColResizeHandle onResize={makeSamResizeHandler(i)} />}
            </span>
          ))}
        </div>

        {/* SAM rows */}
        {filteredSam.map((entry, i) => {
          const isAdmin = entry.username.toLowerCase() === "administrator";
          const hasNtHash = entry.ntHash !== EMPTY_NT;
          return (
            <div
              key={`sam-${entry.username}-${entry.rid}-${i}`}
              className="grid px-4 py-0.5 text-xs row-accent-hover"
              style={{
                gridTemplateColumns: samGridTemplate,
                ...(isAdmin ? {
                  borderLeft: "2px solid var(--accent)",
                  backgroundColor: "rgba(0, 243, 255, 0.06)",
                } : undefined),
              }}
              onContextMenu={(e) => handleSamContextMenu(e, entry)}
            >
              <span
                className="truncate"
                style={{
                  color: isAdmin ? "var(--accent)" : "var(--text-primary)",
                  fontWeight: isAdmin ? 600 : 400,
                }}
                title={entry.username}
              >
                {entry.username}
              </span>
              <span style={{ color: "var(--text-muted)" }}>{entry.rid}</span>
              <span
                className="truncate"
                style={{ color: entry.lmHash === EMPTY_LM ? "var(--text-muted)" : "var(--text-primary)" }}
                title={entry.lmHash}
              >
                {entry.lmHash}
              </span>
              <span
                className="truncate"
                style={{
                  color: hasNtHash ? "var(--text-primary)" : "var(--text-muted)",
                  fontWeight: hasNtHash ? 600 : 400,
                }}
                title={entry.ntHash}
              >
                {entry.ntHash}
              </span>
            </div>
          );
        })}

        {/* CACHED DOMAIN CREDENTIALS section — only if DCC2 entries exist */}
        {hasDcc2 && (
          <>
            <div
              className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.15em] px-4 py-1 mt-2"
              style={{ color: "var(--text-muted)", backgroundColor: "var(--bg-surface)" }}
            >
              <span>Cached Domain Credentials</span>
              <button className="p-0.5 rounded btn-ghost" onClick={copyDcc2Section} title="Copy cached creds">
                <Copy size={10} style={{ color: "var(--text-muted)" }} />
              </button>
            </div>

            {/* DCC2 table header */}
            <div
              className="grid px-4 py-1 text-[11px] font-medium uppercase tracking-wider border-b shrink-0"
              style={{ color: "var(--text-muted)", borderColor: "var(--border)", gridTemplateColumns: dcc2GridTemplate }}
            >
              {DCC2_COLUMNS.map((col, i) => (
                <span
                  key={col.key}
                  className="relative select-none"
                  style={{ textAlign: col.align }}
                >
                  {col.label}
                  {i < DCC2_COLUMNS.length - 1 && <ColResizeHandle onResize={makeDcc2ResizeHandler(i)} />}
                </span>
              ))}
            </div>

            {/* DCC2 rows */}
            {filteredDcc2.map((entry, i) => {
              const isHighlight = HIGHLIGHT_USERS.includes(entry.username.toLowerCase());
              return (
                <div
                  key={`dcc2-${entry.domain}-${entry.username}-${i}`}
                  className="grid px-4 py-0.5 text-xs row-accent-hover"
                  style={{
                    gridTemplateColumns: dcc2GridTemplate,
                    ...(isHighlight ? {
                      borderLeft: "2px solid var(--accent)",
                      backgroundColor: "rgba(0, 243, 255, 0.06)",
                    } : undefined),
                  }}
                  onContextMenu={(e) => handleDcc2ContextMenu(e, entry)}
                >
                  <span
                    className="truncate"
                    style={{ color: "var(--text-muted)" }}
                    title={entry.domain}
                  >
                    {entry.domain}
                  </span>
                  <span
                    className="truncate"
                    style={{
                      color: isHighlight ? "var(--accent)" : "var(--text-primary)",
                      fontWeight: isHighlight ? 600 : 400,
                    }}
                    title={entry.username}
                  >
                    {entry.username}
                  </span>
                  <span
                    className="truncate"
                    style={{ color: "var(--text-primary)" }}
                    title={entry.hash}
                  >
                    {entry.hash}
                  </span>
                </div>
              );
            })}
          </>
        )}

        {/* LSA SECRETS section — only if LSA entries exist */}
        {hasLsa && (
          <>
            <div
              className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.15em] px-4 py-1 mt-2"
              style={{ color: "var(--text-muted)", backgroundColor: "var(--bg-surface)" }}
            >
              <span>LSA Secrets</span>
              <button className="p-0.5 rounded btn-ghost" onClick={copyLsaSection} title="Copy LSA secrets">
                <Copy size={10} style={{ color: "var(--text-muted)" }} />
              </button>
            </div>

            {filteredLsa.map((secret, si) => {
              const isHighType = secret.type === "machine_account" || secret.type === "service" || secret.type === "default_password";
              const typeLabel =
                secret.type === "dpapi" ? "DPAPI" :
                secret.type === "nlkm" ? "NL$KM" :
                secret.type === "machine_account" ? "MACHINE" :
                secret.type === "service" ? "SERVICE" :
                secret.type === "default_password" ? "AUTOLOGON" :
                "OTHER";
              return (
                <div key={`lsa-${si}-${secret.name}`} className="px-4 py-1 border-b" style={{ borderColor: "var(--border)" }}>
                  <div className="flex items-center gap-2 mb-0.5">
                    <span
                      className="text-[9px] font-bold uppercase px-1 py-px rounded"
                      style={{
                        backgroundColor: isHighType ? "rgba(255, 170, 0, 0.15)" : "rgba(0, 243, 255, 0.1)",
                        color: isHighType ? "var(--warning)" : "var(--accent)",
                      }}
                    >
                      {typeLabel}
                    </span>
                    <span className="text-[11px] font-semibold" style={{ color: "var(--text-primary)" }}>
                      {secret.name}
                    </span>
                  </div>
                  {secret.values.map((v, vi) => (
                    <div
                      key={`${si}-${vi}`}
                      className="flex items-baseline gap-3 text-xs py-px row-accent-hover cursor-default"
                      onContextMenu={(e) => handleLsaContextMenu(e, v.label, v.value, secret.name)}
                    >
                      <span
                        className="text-[10px] uppercase shrink-0"
                        style={{ color: "var(--text-muted)", width: "100px" }}
                      >
                        {v.label}
                      </span>
                      <span
                        className="font-mono truncate"
                        style={{
                          color: secret.type === "service" && v.label === "Password"
                            ? "var(--warning)"
                            : secret.type === "default_password" && v.label === "Password"
                              ? "var(--warning)"
                              : "var(--text-primary)",
                          fontWeight: (v.label === "Password") ? 600 : 400,
                        }}
                        title={v.value}
                      >
                        {v.value}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </>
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

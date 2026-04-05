import React, { useState, useCallback } from "react";
import { useListenerStore } from "../../stores/listeners";
import { useConnectionStore } from "../../stores/connection";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import { useNavigationStore } from "../../stores/navigation";
import { usePayloadsStore } from "../../stores/payloads";
import { Trash2, Plus, Code, Radio, Copy } from "lucide-react";
import { ListenerCreateDialog } from "../dialogs/ListenerCreateDialog";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { useAgentStore } from "../../stores/agents";

export function ListenersPanel() {
  const { listeners, removeListener } = useListenerStore();
  const agents = useAgentStore((s) => s.agents);
  const { serverUrl, token } = useConnectionStore();
  const { addToast } = useToastStore();
  const [showCreate, setShowCreate] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    listenerId: string;
  } | null>(null);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.deleteListener(id);
      removeListener(id);
      addToast("Listener deleted", "success");
    } catch {
      // Event will handle removal
    }
  };

  const handleShowStager = useCallback((lsnr: { id: string; name: string }) => {
    usePayloadsStore.getState().setSelectedListenerId(lsnr.id);
    useNavigationStore.getState().setActiveMainTab("payloads");
  }, []);

  const handleContextMenu = useCallback((e: React.MouseEvent, listenerId: string) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, listenerId });
  }, []);

  const contextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!contextMenu) return [];
    const lsnr = listeners.find((l) => l.id === contextMenu.listenerId);
    if (!lsnr) return [];
    return [
      {
        label: "Copy ID",
        icon: <Copy size={12} />,
        onClick: () => {
          navigator.clipboard?.writeText(lsnr.id);
          addToast("Listener ID copied", "success");
        },
      },
      {
        label: "Show stager",
        icon: <Code size={12} />,
        onClick: () => handleShowStager(lsnr),
      },
      {
        label: "Delete listener",
        icon: <Trash2 size={12} />,
        color: "var(--error)",
        onClick: async () => {
          try {
            const client = new ParadigmClient(serverUrl, token);
            await client.deleteListener(lsnr.id);
            removeListener(lsnr.id);
            addToast("Listener deleted", "success");
          } catch { /* socket handles it */ }
        },
      },
    ];
  }, [contextMenu, listeners, removeListener, serverUrl, token, addToast, handleShowStager]);

  return (
    <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Table header */}
      <div
        className="grid grid-cols-[2rem_4rem_1fr_10rem_10rem_3.5rem_4rem_3rem] px-4 text-[10px] font-mono font-semibold uppercase tracking-[0.15em] shrink-0 table-header-glow items-center"
        style={{ color: "var(--text-muted)", borderBottom: "1px solid var(--border)", background: "linear-gradient(180deg, rgba(28, 28, 33, 0.8) 0%, var(--bg-primary) 100%)", paddingTop: 4, paddingBottom: 4 }}
      >
        <span style={{ opacity: 0.5 }}>#</span>
        <span>Type</span>
        <span>Name</span>
        <span>Bind</span>
        <span>Callback</span>
        <span className="text-center">TLS</span>
        <span className="text-center">Agents</span>
        <button
          className="p-1 rounded btn-ghost justify-self-end"
          onClick={() => setShowCreate(true)}
          title="Create listener"
        >
          <Plus size={13} style={{ color: "var(--accent)" }} />
        </button>
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto">
        {listeners.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3" style={{ marginTop: 60 }}>
            <div className="radio-container">
              <div className="radio-wave-ring" />
              <div className="radio-wave-ring" />
              <div className="radio-wave-ring" />
              <div className="radio-center-dot" />
            </div>
            <span className="text-xs font-mono text-shimmer tracking-wider">
              NO LISTENERS ACTIVE
            </span>
          </div>
        ) : (
          listeners.map((lsnr, i) => (
            <div
              key={lsnr.id}
              className="grid grid-cols-[2rem_4rem_1fr_10rem_10rem_3.5rem_4rem_3rem] px-4 font-mono text-[11px] items-center group row-accent-hover row-scanline row-enter"
              style={{ color: "var(--text-primary)", paddingTop: 10, paddingBottom: 10 }}
              onContextMenu={(e) => handleContextMenu(e, lsnr.id)}
            >
              <span style={{ color: "var(--text-muted)", opacity: 0.5 }}>{i + 1}</span>
              <span className="uppercase" style={{ color: "var(--text-muted)" }}>{lsnr.type || "http"}</span>
              <span className="truncate flex items-center gap-2">
                <span className="listener-active-dot" />
                {lsnr.name}
              </span>
              <span className="truncate" style={{ color: "var(--text-muted)" }}>
                {lsnr.bind_host || "0.0.0.0"}:{lsnr.bind_port}
              </span>
              <span className="truncate" style={{ color: "var(--text-secondary)" }}>
                {lsnr.type === "smb"
                  ? `\\\\${lsnr.callback_host}\\pipe\\${lsnr.pipe_name || "paradigm"}`
                  : `${lsnr.callback_host}:${lsnr.callback_port}`}
              </span>
              <span className="text-center">
                {lsnr.type === "smb" ? (
                  <span className="badge badge-info">SMB</span>
                ) : (
                  <span className={lsnr.tls ? "badge badge-success" : "badge badge-muted"}>
                    {lsnr.tls ? "TLS" : "HTTP"}
                  </span>
                )}
              </span>
              <span className="text-center" style={{ color: "var(--accent)" }}>
                {agents.filter((a) => a.listener_id === lsnr.id).length}
              </span>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  className="p-0.5 rounded btn-ghost"
                  onClick={() => handleShowStager(lsnr)}
                  title="Stager"
                >
                  <Code size={11} style={{ color: "var(--accent)" }} />
                </button>
                <button
                  className="p-0.5 rounded btn-ghost"
                  onClick={(e) => handleDelete(e, lsnr.id)}
                  title="Delete"
                >
                  <Trash2 size={11} style={{ color: "var(--error)" }} />
                </button>
              </div>
            </div>
          ))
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

      {/* Dialogs */}
      {showCreate && <ListenerCreateDialog onClose={() => setShowCreate(false)} />}
    </div>
  );
}

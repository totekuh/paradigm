import { useState, useEffect, useCallback, useRef } from "react";
import { useConnectionStore } from "../../stores/connection";
import { useAgentStore } from "../../stores/agents";
import { getSocket } from "../../api/socket";
import { ParadigmClient } from "../../api/client";
import { WifiOff, Activity, LogOut } from "lucide-react";

export function TitleBar() {
  const { connected, serverUrl, token, username, clearAuth, setConnected } = useConnectionStore();
  const agentCount = useAgentStore((s) => s.agents.length);
  const [latency, setLatency] = useState<number | null>(null);
  const [heartbeatKey, setHeartbeatKey] = useState(0);
  const [version, setVersion] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval>>();

  useEffect(() => {
    if (!connected) return;
    const client = new ParadigmClient(serverUrl, token);
    client.getStatus().then((s) => setVersion(s.version || null)).catch(() => {});
  }, [connected, serverUrl, token]);

  const measurePing = useCallback(() => {
    const socket = getSocket();
    if (!socket?.connected) return;
    const start = performance.now();
    socket.emit("ping", () => {
      setLatency(Math.round(performance.now() - start));
      setHeartbeatKey((k) => k + 1);
    });
  }, []);

  useEffect(() => {
    if (!connected) {
      setLatency(null);
      return;
    }
    measurePing();
    intervalRef.current = setInterval(measurePing, 5000);
    return () => clearInterval(intervalRef.current);
  }, [connected, measurePing]);

  return (
    <div
      className="flex items-center justify-between h-12 px-5 select-none shrink-0"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderBottom: "1px solid var(--border)",
        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.5)",
      }}
    >
      {/* Left: brand */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div
            className="w-5 h-5 flex items-center justify-center rounded"
            style={{
              background: "linear-gradient(135deg, rgba(245, 158, 11, 0.2), rgba(245, 158, 11, 0.05))",
              border: "1px solid rgba(245, 158, 11, 0.25)",
              boxShadow: "0 0 8px rgba(245, 158, 11, 0.15)",
            }}
          >
            <span className="text-[10px] font-black font-mono" style={{ color: "var(--accent)" }}>P</span>
          </div>
          <span
            className="text-[13px] font-bold tracking-[0.15em] text-glow font-mono title-flicker"
            style={{ color: "var(--accent)" }}
          >
            PARADIGM
          </span>
        </div>

        {/* Separator */}
        <div style={{ width: 1, height: 16, backgroundColor: "var(--border-bright)" }} />

        <span
          className="text-[10px] font-mono"
          style={{ color: "var(--text-muted)" }}
        >
          {version ? `v${version}` : ""}
        </span>

        {connected && agentCount > 0 && (
          <>
            <div style={{ width: 1, height: 16, backgroundColor: "var(--border-bright)" }} />
            <div className="flex items-center gap-1.5 badge-pop">
              <div
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: "var(--accent)", boxShadow: "0 0 4px var(--accent)" }}
              />
              <span
                className="text-[10px] font-mono font-medium"
                style={{ color: "var(--accent)" }}
              >
                {agentCount} agent{agentCount !== 1 ? "s" : ""}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Right: connection info */}
      <div className="flex items-center gap-4">
        {connected ? (
          <>
            {latency !== null && (
              <div className="flex items-center gap-1.5">
                <Activity size={10} style={{ color: "var(--text-muted)", opacity: 0.6 }} />
                <span
                  className="text-[10px] font-mono tabular-nums"
                  style={{
                    color: latency < 100 ? "var(--success)" : latency < 300 ? "var(--warning)" : "var(--error)",
                  }}
                >
                  {latency}ms
                </span>
              </div>
            )}

            <div style={{ width: 1, height: 16, backgroundColor: "var(--border-bright)" }} />

            <div className="flex items-center gap-2">
              <div className="relative">
                <div
                  className="w-1.5 h-1.5 rounded-full status-dot-glow"
                  style={{ backgroundColor: "var(--success)", color: "var(--success)" }}
                />
                <div
                  key={heartbeatKey}
                  className="absolute inset-0 w-1.5 h-1.5 rounded-full heartbeat-ring"
                  style={{ backgroundColor: "var(--success)" }}
                />
              </div>
              <span className="text-[11px] font-mono" style={{ color: "var(--success)" }}>
                Connected
              </span>
            </div>

            {username && (
              <>
                <div style={{ width: 1, height: 16, backgroundColor: "var(--border-bright)" }} />
                <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                  {username}
                </span>
              </>
            )}

            <div style={{ width: 1, height: 16, backgroundColor: "var(--border-bright)" }} />

            <button
              onClick={() => { clearAuth(); setConnected(false); window.location.reload(); }}
              className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider transition-colors"
              style={{ color: "var(--text-muted)" }}
              onMouseEnter={(e) => e.currentTarget.style.color = "var(--error)"}
              onMouseLeave={(e) => e.currentTarget.style.color = "var(--text-muted)"}
              title="Logout"
            >
              <LogOut size={11} />
            </button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <WifiOff size={11} style={{ color: "var(--error)" }} />
            <span className="text-[11px] font-mono" style={{ color: "var(--error)", opacity: 0.8 }}>
              Disconnected
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

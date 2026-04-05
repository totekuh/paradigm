import React, { useState, useCallback, useEffect } from "react";
import { useConnectionStore } from "../../stores/connection";
import { ParadigmClient } from "../../api/client";
import { Loader2, Lock } from "lucide-react";

const ASCII_BANNER = `
 ██████╗  █████╗ ██████╗  █████╗ ██████╗ ██╗ ██████╗ ███╗   ███╗
 ██╔══██╗██╔══██╗██╔══██╗██╔══██╗██╔══██╗██║██╔════╝ ████╗ ████║
 ██████╔╝███████║██████╔╝███████║██║  ██║██║██║  ███╗██╔████╔██║
 ██╔═══╝ ██╔══██║██╔══██╗██╔══██║██║  ██║██║██║   ██║██║╚██╔╝██║
 ██║     ██║  ██║██║  ██║██║  ██║██████╔╝██║╚██████╔╝██║ ╚═╝ ██║
 ╚═╝     ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═════╝ ╚═╝ ╚═════╝ ╚═╝     ╚═╝`.trim();

interface Props {
  onConnect: () => void;
}

export function ConnectDialog({ onConnect }: Props) {
  const { token, setConnected, setError, setAuth, clearAuth } = useConnectionStore();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const origin = window.location.origin;

  // Auto-verify stored token on mount
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const client = new ParadigmClient(origin, token);
        const res = await client.verify();
        if (!cancelled && res.valid) {
          setConnected(true);
          onConnect();
        } else if (!cancelled) {
          clearAuth();
        }
      } catch {
        if (!cancelled) clearAuth();
      }
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const client = new ParadigmClient(origin);
      const res = await client.login(username, password);
      setAuth(res.token, res.username);
      setConnected(true);
      onConnect();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.startsWith("401:")) {
        setErr("Invalid credentials");
      } else {
        setErr(msg);
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [origin, username, password, setAuth, setConnected, setError, onConnect]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleLogin();
    },
    [handleLogin],
  );

  return (
    <div className="flex items-center justify-center h-screen noise-bg crt-scanlines vignette grid-bg" style={{ backgroundColor: "var(--bg-primary)" }}>
      <div className="dialog-panel dialog-panel-glow rounded-xl w-[36rem] p-10 flex flex-col items-center text-center dialog-rise relative overflow-hidden">
        {/* Scan line sweep */}
        <div className="dialog-scan-line" />

        {/* HUD corner brackets */}
        <div className="hud-corner hud-corner-tl" />
        <div className="hud-corner hud-corner-tr" />
        <div className="hud-corner hud-corner-bl" />
        <div className="hud-corner hud-corner-br" />

        {/* ASCII Banner */}
        <pre
          className="font-mono text-[7px] leading-[1.15] tracking-tight text-glow ascii-reveal select-none mb-0 mt-2 relative z-[2]"
          style={{ color: "var(--accent)" }}
        >
          {ASCII_BANNER}
        </pre>

        {/* ASCII Banner reflection */}
        <pre
          className="font-mono text-[7px] leading-[1.15] tracking-tight ascii-reflection mb-2"
          style={{ color: "var(--accent)" }}
          aria-hidden="true"
        >
          {ASCII_BANNER}
        </pre>

        {/* Accent line */}
        <div className="w-48 mb-3 glow-line" />

        {/* Subtitle */}
        <p className="text-[11px] mb-10 font-mono tracking-[0.25em] uppercase subtitle-fade" style={{ color: "var(--text-muted)" }}>
          Command &amp; Control Framework
        </p>

        {/* Login fields */}
        <div className="w-full max-w-xs space-y-3 relative z-[2]">
          <div className="flex items-center gap-2 mb-2 field-stagger-1" style={{ color: "var(--accent)" }}>
            <Lock size={12} />
            <span className="text-[10px] font-mono uppercase tracking-wider">Operator Login</span>
          </div>

          <div className="text-left field-stagger-2">
            <label className="block text-[10px] font-medium uppercase tracking-wider mb-1.5" style={{ color: "var(--text-muted)" }}>
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={handleKeyDown}
              className="w-full px-3 py-2.5 rounded-lg text-sm font-mono input-field"
              placeholder="paradigm"
              autoFocus
            />
          </div>
          <div className="text-left field-stagger-3">
            <label className="block text-[10px] font-medium uppercase tracking-wider mb-1.5" style={{ color: "var(--text-muted)" }}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={handleKeyDown}
              className="w-full px-3 py-2.5 rounded-lg text-sm font-mono input-field"
              placeholder="••••••••"
            />
          </div>
        </div>

        {/* Error */}
        {err && (
          <div
            className="w-full max-w-xs mt-3 px-3 py-2 rounded-lg text-xs text-left error-box"
            style={{
              backgroundColor: "var(--error-dim)",
              color: "var(--error)",
              border: "1px solid rgba(248, 113, 113, 0.2)",
            }}
          >
            {err}
          </div>
        )}

        {/* Login button */}
        <button
          onClick={handleLogin}
          disabled={loading || !username || !password}
          className="w-full max-w-xs mt-6 py-2.5 rounded-lg text-sm btn-primary btn-sweep flex items-center justify-center gap-2 field-stagger-4 relative z-[2]"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          {loading ? "Authenticating..." : "Login"}
        </button>

        {/* Version */}
        <span className="mt-8 text-[10px] font-mono field-stagger-5" style={{ color: "var(--text-muted)", opacity: 0.35 }}>
          v1.0.0
        </span>
      </div>
    </div>
  );
}

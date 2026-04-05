import React, { useState, useCallback, useEffect } from "react";
import { useConnectionStore } from "../../stores/connection";
import { useEventStore } from "../../stores/events";
import { ParadigmClient } from "../../api/client";
import { Radio, X, Lock } from "lucide-react";

interface Props {
  onClose: () => void;
}

export function ListenerCreateDialog({ onClose }: Props) {
  const { serverUrl, token } = useConnectionStore();
  const { addEvent } = useEventStore();
  const [listenerType, setListenerType] = useState("http");
  const [listenerTypes, setListenerTypes] = useState<string[]>(["http"]);
  const [bindPort, setBindPort] = useState("8443");
  const [callbackHost, setCallbackHost] = useState("");
  const [bindHost, setBindHost] = useState("0.0.0.0");
  const [callbackPort, setCallbackPort] = useState("");
  const [name, setName] = useState("");
  const [tls, setTls] = useState(false);
  const [pipeName, setPipeName] = useState("paradigm");
  const [interfaces, setInterfaces] = useState<string[]>(["0.0.0.0"]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const isSmb = listenerType === "smb";

  useEffect(() => {
    const client = new ParadigmClient(serverUrl, token);
    client.getInterfaces().then(setInterfaces).catch(() => {});
    client.getListenerTypes().then((types) => {
      setListenerTypes(types);
      if (types.length > 0 && !types.includes(listenerType)) {
        setListenerType(types[0]);
      }
    }).catch(() => {});
  }, [serverUrl, token]);

  const handleTypeChange = useCallback((type: string) => {
    setListenerType(type);
    setErr(null);
    if (type === "smb") {
      setBindPort("445");
      setTls(false);
      setCallbackPort("");
    } else {
      setBindPort("8443");
    }
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  const handleCreate = useCallback(async () => {
    if (!bindPort || !callbackHost) {
      setErr("Bind port and callback host are required");
      return;
    }

    setLoading(true);
    setErr(null);
    try {
      const client = new ParadigmClient(serverUrl, token);
      const payload: Record<string, unknown> = {
        type: listenerType,
        bind_port: parseInt(bindPort, 10),
        callback_host: callbackHost,
        bind_host: bindHost,
      };
      if (isSmb) {
        if (pipeName) payload.pipe_name = pipeName;
      } else {
        payload.tls = tls;
        if (callbackPort) payload.callback_port = parseInt(callbackPort, 10);
      }
      if (name) payload.name = name;

      const info = await client.createListener(
        payload as unknown as Parameters<typeof client.createListener>[0],
      );
      addEvent("listener_new", `Created listener ${info.name} on ${info.url}`);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [serverUrl, token, listenerType, bindPort, callbackHost, bindHost, callbackPort, name, tls, pipeName, isSmb, addEvent, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleCreate();
    },
    [handleCreate],
  );

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-[26rem] p-6 dialog-rise" onKeyDown={handleKeyDown}>
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <Radio size={16} style={{ color: "var(--accent)" }} />
            <h2 className="text-sm font-semibold font-mono tracking-wide" style={{ color: "var(--accent)" }}>
              Create Listener
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded btn-ghost">
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        {/* Required fields */}
        <div
          className="rounded-lg p-3 mb-3"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          <div className="grid grid-cols-[1fr_1fr_1.4fr] gap-3">
            <SelectField label="Type" value={listenerType} onChange={handleTypeChange} options={listenerTypes} />
            <Field
              label="Bind Port"
              required
              value={bindPort}
              onChange={setBindPort}
              placeholder={isSmb ? "445" : "8443"}
              type="number"
              autoFocus
            />
            <Field
              label="Callback Host"
              required
              value={callbackHost}
              onChange={setCallbackHost}
              placeholder="10.0.0.1"
            />
          </div>
        </div>

        {/* Optional fields */}
        <div className="space-y-2.5 mb-4">
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Bind Host" value={bindHost} onChange={setBindHost} options={interfaces} />
            {isSmb ? (
              <Field label="Pipe Name" value={pipeName} onChange={setPipeName} placeholder="paradigm" />
            ) : (
              <Field label="Callback Port" value={callbackPort} onChange={setCallbackPort} placeholder="same as bind" type="number" />
            )}
          </div>
          <Field label="Name" value={name} onChange={setName} placeholder="auto-generated" />

          {/* TLS toggle — HTTP only */}
          {!isSmb && (
            <label className="flex items-center gap-2.5 cursor-pointer py-1.5 px-1">
              <div
                className="relative w-8 h-4 rounded-full transition-colors"
                style={{ backgroundColor: tls ? "var(--accent-dim)" : "var(--bg-elevated)", border: "1px solid var(--border)" }}
                onClick={() => setTls(!tls)}
              >
                <div
                  className="absolute top-0.5 w-3 h-3 rounded-full transition-all duration-150"
                  style={{
                    backgroundColor: tls ? "var(--accent)" : "var(--text-muted)",
                    left: tls ? "16px" : "1px",
                    boxShadow: tls ? "0 0 6px var(--accent-glow)" : "none",
                  }}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Lock size={11} style={{ color: tls ? "var(--accent)" : "var(--text-muted)", opacity: tls ? 1 : 0.5 }} />
                <span className="text-xs" style={{ color: tls ? "var(--text-primary)" : "var(--text-muted)" }}>
                  Enable TLS (self-signed)
                </span>
              </div>
            </label>
          )}
        </div>

        {/* Error */}
        {err && (
          <p className="text-xs mb-3 px-1 font-mono" style={{ color: "var(--error)" }}>
            {err}
          </p>
        )}

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={loading || !bindPort || !callbackHost}
            className="px-6 py-2 rounded-lg text-xs font-mono font-semibold btn-primary"
          >
            {loading ? "Creating..." : "Create Listener"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  required,
  type,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  required?: boolean;
  type?: string;
  autoFocus?: boolean;
}) {
  return (
    <div>
      <label className="block text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: "var(--text-muted)" }}>
        {label}{required && <span style={{ color: "var(--accent)" }}> *</span>}
      </label>
      <input
        type={type || "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
        placeholder={placeholder}
        autoFocus={autoFocus}
      />
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <div>
      <label className="block text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: "var(--text-muted)" }}>
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    </div>
  );
}

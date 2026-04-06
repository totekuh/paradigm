import React, { useState, useEffect, useCallback } from "react";
import { useListenerStore } from "../../stores/listeners";
import { usePayloadsStore } from "../../stores/payloads";
import { useConnectionStore } from "../../stores/connection";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import type { PayloadType, StagerInfo } from "../../api/types";
import { Copy, Check, Zap, ChevronDown, Radio, Download } from "lucide-react";

const STAGER_VARIANTS: { key: keyof StagerInfo; label: string; description: string }[] = [
  { key: "download_cradle", label: "Download Cradle", description: "IEX + Net.WebClient" },
  { key: "invoke_webrequest", label: "Invoke-WebRequest", description: "IEX + iwr" },
  { key: "encoded_command", label: "Encoded Command", description: "Base64 -enc flag" },
  { key: "start_process", label: "Start-Process", description: "Background hidden window" },
  { key: "wmi_create", label: "WMI Create", description: "Win32_Process::Create" },
  { key: "schtasks", label: "Scheduled Task", description: "schtasks one-shot" },
];

const SHELLCODE_VARIANTS: { key: keyof StagerInfo; label: string; description: string }[] = [
  { key: "shellcode_base64", label: "Base64", description: "Raw bytes base64-encoded" },
  { key: "shellcode_hex", label: "Hex", description: "Hex string" },
  { key: "shellcode_c_array", label: "C Array", description: "unsigned char buf[]" },
  { key: "shellcode_python", label: "Python", description: "buf = b\"\\x...\"" },
  { key: "shellcode_powershell", label: "PowerShell", description: "[Byte[]] $buf" },
  { key: "shellcode_csharp", label: "C#", description: "byte[] buf" },
];

const STAGER_SC_VARIANTS: { key: keyof StagerInfo; label: string; description: string }[] = [
  { key: "stager_base64", label: "Base64", description: "Raw bytes base64-encoded" },
  { key: "stager_hex", label: "Hex", description: "Hex string" },
  { key: "stager_c_array", label: "C Array", description: "unsigned char buf[]" },
  { key: "stager_python", label: "Python", description: "buf = b\"\\x...\"" },
  { key: "stager_powershell", label: "PowerShell", description: "[Byte[]] $buf" },
  { key: "stager_csharp", label: "C#", description: "byte[] buf" },
];

const LINUX_VARIANTS: { key: keyof StagerInfo; label: string; description: string }[] = [
  { key: "wget_execute", label: "wget", description: "Download + chmod + execute" },
  { key: "curl_execute", label: "curl", description: "Download + chmod + execute" },
  { key: "curl_memfd", label: "Fileless (memfd)", description: "curl | python3 memfd_create — no disk write" },
  { key: "python_execute", label: "Python", description: "urllib download + execute" },
  { key: "nohup_background", label: "nohup", description: "Background with nohup, no output" },
];

function isShellcodeStager(stager: StagerInfo): boolean {
  return !!stager.shellcode_base64;
}

function hasAsmStager(stager: StagerInfo): boolean {
  return !!stager.stager_base64;
}

function isNativeLinux(stager: StagerInfo): boolean {
  return !!stager.elf_size;
}

export function PayloadsPanel() {
  const { listeners } = useListenerStore();
  const { serverUrl, token } = useConnectionStore();
  const { addToast } = useToastStore();
  const {
    selectedListenerId, setSelectedListenerId,
    selectedPayloadType, setSelectedPayloadType,
    payloadTypes, setPayloadTypes,
    generatedStager, setGeneratedStager,
    loading, setLoading,
  } = usePayloadsStore();

  const [copied, setCopied] = useState<string | null>(null);

  // Fetch payload types on mount
  useEffect(() => {
    const client = new ParadigmClient(serverUrl, token);
    client.getPayloadTypes().then(setPayloadTypes).catch(() => {});
  }, [serverUrl, token, setPayloadTypes]);

  // Auto-select first listener if none selected
  useEffect(() => {
    if (!selectedListenerId && listeners.length > 0) {
      setSelectedListenerId(listeners[0].id);
    }
    // Clear selection if listener was deleted
    if (selectedListenerId && !listeners.find((l) => l.id === selectedListenerId)) {
      setSelectedListenerId(listeners.length > 0 ? listeners[0].id : null);
    }
  }, [listeners, selectedListenerId, setSelectedListenerId]);

  // Auto-select first payload type for the selected listener's type
  useEffect(() => {
    if (!selectedListenerId) return;
    const lsnr = listeners.find((l) => l.id === selectedListenerId);
    if (!lsnr) return;
    const lType = lsnr.type || "http";
    const types = payloadTypes[lType];
    if (types && types.length > 0 && !selectedPayloadType) {
      setSelectedPayloadType(types[0].name);
    }
  }, [selectedListenerId, listeners, payloadTypes, selectedPayloadType, setSelectedPayloadType]);

  const handleGenerate = useCallback(async () => {
    if (!selectedListenerId || !selectedPayloadType) return;
    setLoading(true);
    try {
      const client = new ParadigmClient(serverUrl, token);
      const stager = await client.getStager(selectedListenerId, selectedPayloadType);
      setGeneratedStager(stager);
    } catch (e) {
      addToast(`Failed to generate stager: ${(e as Error).message}`, "error");
    } finally {
      setLoading(false);
    }
  }, [selectedListenerId, selectedPayloadType, serverUrl, token, setGeneratedStager, setLoading, addToast]);

  const handleCopy = useCallback((key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(key);
    addToast("Copied to clipboard", "success");
    setTimeout(() => setCopied(null), 1500);
  }, [addToast]);

  const handleDownloadBin = useCallback(() => {
    if (!selectedListenerId || !selectedPayloadType) return;
    const client = new ParadigmClient(serverUrl, token);
    const url = client.getStagerRawUrl(selectedListenerId, selectedPayloadType);
    const a = document.createElement("a");
    a.href = url;
    a.download = `paradigm_${selectedPayloadType}.bin`;
    // Add auth header via fetch for download
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.blob())
      .then((blob) => {
        const blobUrl = URL.createObjectURL(blob);
        a.href = blobUrl;
        a.click();
        URL.revokeObjectURL(blobUrl);
      })
      .catch((e) => addToast(`Download failed: ${(e as Error).message}`, "error"));
  }, [selectedListenerId, selectedPayloadType, serverUrl, token, addToast]);

  const selectedListener = listeners.find((l) => l.id === selectedListenerId);
  const listenerType = selectedListener?.type || "http";
  const availableTypes: PayloadType[] = payloadTypes[listenerType] || [];

  const isShellcode = generatedStager ? isShellcodeStager(generatedStager) : false;
  const hasStager = generatedStager ? hasAsmStager(generatedStager) : false;
  const variants = isShellcode ? SHELLCODE_VARIANTS : STAGER_VARIANTS;

  // No listeners state
  if (listeners.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="radio-container">
          <div className="radio-wave-ring" />
          <div className="radio-wave-ring" />
          <div className="radio-wave-ring" />
          <div className="radio-center-dot" />
        </div>
        <span className="text-xs font-mono text-shimmer tracking-wider">
          NO LISTENERS ACTIVE — CREATE A LISTENER FIRST
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 h-full overflow-y-auto px-6 py-4" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Listener selector */}
      <div className="mb-5">
        <label
          className="text-[10px] font-semibold font-mono uppercase tracking-[0.15em] mb-1.5 block"
          style={{ color: "var(--text-muted)" }}
        >
          Listener
        </label>
        <div className="relative inline-block">
          <select
            className="appearance-none text-sm font-mono pl-3 pr-8 py-1.5 rounded-lg cursor-pointer outline-none"
            style={{
              backgroundColor: "var(--bg-elevated)",
              border: "1px solid var(--border-bright)",
              color: "var(--text-primary)",
            }}
            value={selectedListenerId || ""}
            onChange={(e) => {
              setSelectedListenerId(e.target.value);
              setSelectedPayloadType(null);
            }}
          >
            {listeners.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.type === "smb"
                  ? `SMB · \\\\${l.callback_host}\\pipe\\${l.pipe_name || "paradigm"}`
                  : `${l.tls ? "HTTPS" : "HTTP"} · ${l.callback_host}:${l.callback_port}`})
              </option>
            ))}
          </select>
          <ChevronDown
            size={12}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--text-muted)" }}
          />
        </div>
      </div>

      {/* Payload type cards */}
      {availableTypes.length > 0 && (
        <div className="flex flex-wrap gap-3 mb-5">
          {availableTypes.map((pt) => {
            const isSelected = selectedPayloadType === pt.name;
            return (
              <button
                key={pt.name}
                className="flex flex-col items-start gap-1 px-4 py-3 rounded-lg transition-all duration-150 text-left"
                style={{
                  backgroundColor: isSelected ? "var(--accent-glow)" : "var(--bg-elevated)",
                  border: isSelected ? "1px solid var(--accent)" : "1px solid var(--border)",
                  boxShadow: isSelected ? "0 0 12px var(--accent-glow)" : undefined,
                }}
                onClick={() => {
                  setSelectedPayloadType(pt.name);
                  setGeneratedStager(null);
                }}
              >
                <div className="flex items-center gap-2">
                  <Zap size={12} style={{ color: isSelected ? "var(--accent)" : "var(--text-muted)" }} />
                  <span
                    className="text-xs font-semibold font-mono"
                    style={{ color: isSelected ? "var(--accent)" : "var(--text-primary)" }}
                  >
                    {pt.label}
                  </span>
                  <span
                    className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded"
                    style={{
                      color: pt.platform === "linux" ? "var(--warning)" : "var(--accent)",
                      backgroundColor: pt.platform === "linux" ? "rgba(251, 191, 36, 0.12)" : "rgba(245, 158, 11, 0.12)",
                      border: pt.platform === "linux" ? "1px solid rgba(251, 191, 36, 0.25)" : "1px solid rgba(245, 158, 11, 0.25)",
                    }}
                  >
                    {pt.platform}
                  </span>
                </div>
                <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                  {pt.description}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Generate button */}
      {selectedPayloadType && (
        <div className="mb-5">
          <button
            className="px-4 py-1.5 rounded-lg text-xs font-semibold font-mono tracking-wider uppercase transition-all duration-150"
            style={{
              backgroundColor: loading ? "var(--bg-elevated)" : "var(--accent-glow)",
              border: "1px solid var(--accent)",
              color: "var(--accent)",
              opacity: loading ? 0.5 : 1,
              cursor: loading ? "wait" : "pointer",
            }}
            onClick={handleGenerate}
            disabled={loading}
          >
            {loading ? "Generating..." : "Generate"}
          </button>
        </div>
      )}

      {/* Generated output — PowerShell one-liners */}
      {generatedStager && !isShellcode && !isNativeLinux(generatedStager) && (
        <>
          <div className="flex items-center gap-2 mb-4 pb-2" style={{ borderBottom: "1px solid var(--border)" }}>
            <span className="text-[10px] font-semibold font-mono uppercase tracking-[0.15em]" style={{ color: "var(--text-muted)" }}>
              Stager One-Liners
            </span>
            <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)", opacity: 0.6 }}>
              {generatedStager.pipe_path || generatedStager.url}
            </span>
          </div>
          {STAGER_VARIANTS.map(({ key, label, description }) => {
            const text = generatedStager[key] as string;
            if (!text) return null;
            const isCopied = copied === key;
            return (
              <div key={key} style={{ marginBottom: 20 }}>
                <div className="flex items-baseline gap-2.5 mb-1.5">
                  <span className="text-[11px] font-semibold" style={{ color: "var(--text-primary)" }}>{label}</span>
                  <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>{description}</span>
                </div>
                <div className="relative">
                  <pre className="text-[11px] pl-4 pr-16 py-2.5 rounded-lg overflow-x-auto leading-relaxed"
                    style={{ backgroundColor: "rgba(0, 0, 0, 0.3)", border: "1px solid var(--border)", color: "var(--text-secondary)", boxShadow: "inset 0 1px 3px rgba(0, 0, 0, 0.2)" }}>
                    {text}
                  </pre>
                  <button className="absolute top-2 right-2 flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-medium btn-ghost transition-colors"
                    style={{ color: isCopied ? "var(--success)" : "var(--accent)", backgroundColor: "rgba(0, 0, 0, 0.5)" }}
                    onClick={() => handleCopy(key, text)}>
                    {isCopied ? <Check size={10} /> : <Copy size={10} />}
                    {isCopied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {/* Generated output — Native Linux one-liners */}
      {generatedStager && isNativeLinux(generatedStager) && (
        <>
          <div className="flex items-center justify-between mb-4 pb-2" style={{ borderBottom: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold font-mono uppercase tracking-[0.15em]" style={{ color: "var(--text-muted)" }}>
                Deployment One-Liners
              </span>
              <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)", opacity: 0.6 }}>
                {generatedStager.url} &middot; {generatedStager.elf_size?.toLocaleString()} bytes
              </span>
            </div>
            <button
              className="flex items-center gap-1.5 px-3 py-1 rounded text-[10px] font-semibold font-mono uppercase tracking-wider transition-all duration-150"
              style={{ backgroundColor: "var(--accent-glow)", border: "1px solid var(--accent)", color: "var(--accent)" }}
              onClick={handleDownloadBin}
            >
              <Download size={10} />
              ELF
            </button>
          </div>
          {LINUX_VARIANTS.map(({ key, label, description }) => {
            const text = generatedStager[key] as string;
            if (!text) return null;
            const isCopied = copied === key;
            return (
              <div key={key} style={{ marginBottom: 20 }}>
                <div className="flex items-baseline gap-2.5 mb-1.5">
                  <span className="text-[11px] font-semibold" style={{ color: "var(--text-primary)" }}>{label}</span>
                  <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>{description}</span>
                </div>
                <div className="relative">
                  <pre className="text-[11px] pl-4 pr-16 py-2.5 rounded-lg overflow-x-auto leading-relaxed"
                    style={{ backgroundColor: "rgba(0, 0, 0, 0.3)", border: "1px solid var(--border)", color: "var(--text-secondary)", boxShadow: "inset 0 1px 3px rgba(0, 0, 0, 0.2)" }}>
                    {text}
                  </pre>
                  <button className="absolute top-2 right-2 flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-medium btn-ghost transition-colors"
                    style={{ color: isCopied ? "var(--success)" : "var(--accent)", backgroundColor: "rgba(0, 0, 0, 0.5)" }}
                    onClick={() => handleCopy(key, text)}>
                    {isCopied ? <Check size={10} /> : <Copy size={10} />}
                    {isCopied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {/* Shellcode output — two sections: staged (small) + stageless (full) */}
      {generatedStager && isShellcode && (
        <>
          {/* --- Staged shellcode card --- */}
          {hasStager && (
            <div className="rounded-lg mb-6 overflow-hidden" style={{ border: "1px solid var(--accent)", backgroundColor: "rgba(0,0,0,0.15)" }}>
              <div className="flex items-center justify-between px-4 py-2.5" style={{ borderBottom: "1px solid var(--border)", backgroundColor: "rgba(0,0,0,0.2)" }}>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-bold font-mono uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                    Staged
                  </span>
                  <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                    {generatedStager.shellcode_arch} &middot; {generatedStager.stager_size?.toLocaleString()} bytes
                  </span>
                </div>
                <button
                  className="flex items-center gap-1.5 px-3 py-1 rounded text-[10px] font-semibold font-mono uppercase tracking-wider transition-all duration-150"
                  style={{ backgroundColor: "var(--accent-glow)", border: "1px solid var(--accent)", color: "var(--accent)" }}
                  onClick={() => {
                    const b64 = generatedStager.stager_base64;
                    if (!b64) return;
                    const bin = atob(b64);
                    const arr = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                    const blob = new Blob([arr], { type: "application/octet-stream" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url; a.download = "stager.bin"; a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download size={10} />
                  .bin
                </button>
              </div>
              <div className="px-4 py-1.5" style={{ backgroundColor: "rgba(0,0,0,0.1)" }}>
                <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                  Tiny stager — downloads full agent from listener at runtime. Use for process injection.
                </span>
              </div>
              <div className="px-4 py-3 flex flex-col gap-4">
                {STAGER_SC_VARIANTS.map(({ key, label, description }) => {
                  const text = generatedStager[key] as string;
                  if (!text) return null;
                  const isCopied = copied === key;
                  return (
                    <div key={key}>
                      <div className="flex items-baseline gap-2 mb-1">
                        <span className="text-[10px] font-semibold" style={{ color: "var(--text-primary)" }}>{label}</span>
                        <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>{description}</span>
                      </div>
                      <div className="relative">
                        <pre className="text-[11px] pl-3 pr-14 py-2 rounded overflow-x-auto leading-relaxed"
                          style={{ backgroundColor: "rgba(0, 0, 0, 0.3)", border: "1px solid var(--border)", color: "var(--text-secondary)", maxHeight: "100px" }}>
                          {text}
                        </pre>
                        <button className="absolute top-1.5 right-1.5 flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-medium btn-ghost transition-colors"
                          style={{ color: isCopied ? "var(--success)" : "var(--accent)", backgroundColor: "rgba(0, 0, 0, 0.5)" }}
                          onClick={() => handleCopy(key, text)}>
                          {isCopied ? <Check size={9} /> : <Copy size={9} />}
                          {isCopied ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* --- Stageless shellcode card --- */}
          <div className="rounded-lg mb-6 overflow-hidden" style={{ border: "1px solid var(--border)", backgroundColor: "rgba(0,0,0,0.15)" }}>
            <div className="flex items-center justify-between px-4 py-2.5" style={{ borderBottom: "1px solid var(--border)", backgroundColor: "rgba(0,0,0,0.2)" }}>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-bold font-mono uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  Stageless
                </span>
                <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                  {generatedStager.shellcode_arch} &middot; {generatedStager.shellcode_size?.toLocaleString()} bytes
                </span>
              </div>
              <button
                className="flex items-center gap-1.5 px-3 py-1 rounded text-[10px] font-semibold font-mono uppercase tracking-wider transition-all duration-150"
                style={{ backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                onClick={handleDownloadBin}
              >
                <Download size={10} />
                .bin
              </button>
            </div>
            <div className="px-4 py-1.5" style={{ backgroundColor: "rgba(0,0,0,0.1)" }}>
              <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                Full agent embedded — no staging callback needed. Larger payload.
              </span>
            </div>
            <div className="px-4 py-3 flex flex-col gap-4">
              {SHELLCODE_VARIANTS.map(({ key, label, description }) => {
                const text = generatedStager[key] as string;
                if (!text) return null;
                const isCopied = copied === key;
                return (
                  <div key={key}>
                    <div className="flex items-baseline gap-2 mb-1">
                      <span className="text-[10px] font-semibold" style={{ color: "var(--text-primary)" }}>{label}</span>
                      <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>{description}</span>
                    </div>
                    <div className="relative">
                      <pre className="text-[11px] pl-3 pr-14 py-2 rounded overflow-x-auto leading-relaxed"
                        style={{ backgroundColor: "rgba(0, 0, 0, 0.3)", border: "1px solid var(--border)", color: "var(--text-secondary)", maxHeight: "100px" }}>
                        {text}
                      </pre>
                      <button className="absolute top-1.5 right-1.5 flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-medium btn-ghost transition-colors"
                        style={{ color: isCopied ? "var(--success)" : "var(--accent)", backgroundColor: "rgba(0, 0, 0, 0.5)" }}
                        onClick={() => handleCopy(key, text)}>
                        {isCopied ? <Check size={9} /> : <Copy size={9} />}
                        {isCopied ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useConnectionStore } from "../../stores/connection";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import { Trash2, Upload, Code, FileText } from "lucide-react";

interface ScriptEntry {
  name: string;
  size: number;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ScriptsPanel() {
  const { serverUrl, token } = useConnectionStore();
  const { addToast } = useToastStore();
  const [scripts, setScripts] = useState<ScriptEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchScripts = useCallback(() => {
    if (!serverUrl || !token) return;
    const client = new ParadigmClient(serverUrl, token);
    client.getScripts().then(setScripts).catch(() => {});
  }, [serverUrl, token]);

  useEffect(() => {
    fetchScripts();
  }, [fetchScripts]);

  const handleUpload = useCallback(async () => {
    const input = fileInputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }, []);

  const handleFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".ps1")) {
      addToast("Only .ps1 files allowed", "error");
      return;
    }
    setLoading(true);
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.uploadScript(file);
      addToast(`Uploaded ${file.name}`, "success");
      fetchScripts();
    } catch {
      addToast("Upload failed", "error");
    } finally {
      setLoading(false);
    }
  }, [serverUrl, token, addToast, fetchScripts]);

  const handleDelete = useCallback(async (name: string) => {
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.deleteScript(name);
      addToast(`Deleted ${name}`, "success");
      fetchScripts();
    } catch {
      addToast("Delete failed", "error");
    }
  }, [serverUrl, token, addToast, fetchScripts]);

  return (
    <div className="flex flex-col h-full">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".ps1"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Header row */}
      <div
        className="grid grid-cols-[2rem_1fr_6rem_3rem] px-4 py-2 text-[10px] font-semibold font-mono uppercase tracking-wider shrink-0"
        style={{ color: "var(--text-muted)", borderBottom: "1px solid var(--border)" }}
      >
        <span>#</span>
        <span>Name</span>
        <span className="text-right">Size</span>
        <button
          className="p-1 rounded btn-ghost justify-self-end"
          onClick={handleUpload}
          disabled={loading}
          title="Upload script"
        >
          <Upload size={13} style={{ color: "var(--accent)" }} />
        </button>
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto">
        {scripts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3" style={{ marginTop: 60 }}>
            <Code size={28} style={{ color: "var(--text-muted)", opacity: 0.3 }} />
            <span className="text-xs font-mono text-shimmer tracking-wider">
              NO SCRIPTS
            </span>
            <button
              onClick={handleUpload}
              className="mt-2 px-4 py-1.5 rounded-lg text-[11px] font-mono font-semibold btn-primary"
            >
              Upload Script
            </button>
          </div>
        ) : (
          scripts.map((s, i) => (
            <div
              key={s.name}
              className="grid grid-cols-[2rem_1fr_6rem_3rem] px-4 font-mono text-[11px] items-center group row-accent-hover row-scanline row-enter"
              style={{ color: "var(--text-primary)", paddingTop: 10, paddingBottom: 10 }}
            >
              <span style={{ color: "var(--text-muted)", opacity: 0.5 }}>{i + 1}</span>
              <span className="truncate flex items-center gap-2">
                <FileText size={12} style={{ color: "var(--accent)", opacity: 0.7 }} />
                {s.name}
              </span>
              <span className="text-right" style={{ color: "var(--text-muted)" }}>
                {formatSize(s.size)}
              </span>
              <div className="flex items-center justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  className="p-0.5 rounded btn-ghost"
                  onClick={() => handleDelete(s.name)}
                  title="Delete"
                >
                  <Trash2 size={11} style={{ color: "var(--error)" }} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

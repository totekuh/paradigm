import React, { useState, useCallback, useRef, useEffect } from "react";
import { Search, X } from "lucide-react";
import type { SnafflerScanConfig } from "../../lib/snafflerScan";

interface Props {
  defaultPath: string;
  onStart: (config: SnafflerScanConfig) => void;
  onClose: () => void;
}

const MIN_INTEREST_OPTIONS = [
  { value: 0, label: "All" },
  { value: 1, label: "Yellow+" },
  { value: 2, label: "Red+" },
  { value: 3, label: "Black only" },
];

export function SnafflerScanDialog({ defaultPath, onStart, onClose }: Props) {
  const [rootPath, setRootPath] = useState(defaultPath);
  const [maxDepth, setMaxDepth] = useState("");
  const [minInterest, setMinInterest] = useState(0);
  const [maxReadBytes, setMaxReadBytes] = useState("2097152");
  const [exclusions, setExclusions] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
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

  const handleSubmit = useCallback(() => {
    const depth = maxDepth.trim() === "" ? null : parseInt(maxDepth, 10);
    if (depth != null && (isNaN(depth) || depth < 0)) return;
    const readBytes = parseInt(maxReadBytes, 10);
    if (isNaN(readBytes) || readBytes < 0) return;
    const parsedExclusions = exclusions
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    onStart({
      rootPath: rootPath || defaultPath,
      maxDepth: depth,
      minInterest,
      maxReadBytes: readBytes,
      exclusions: parsedExclusions,
    });
    onClose();
  }, [rootPath, maxDepth, minInterest, maxReadBytes, exclusions, defaultPath, onStart, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleSubmit();
    },
    [handleSubmit],
  );

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 dialog-overlay"
      onClick={handleOverlayClick}
    >
      <div className="dialog-panel rounded-xl w-80 p-6 dialog-rise" onKeyDown={handleKeyDown}>
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <Search size={16} style={{ color: "var(--accent)" }} />
            <h2 className="text-sm font-semibold font-mono tracking-wide" style={{ color: "var(--accent)" }}>
              Snaffler Scan
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded btn-ghost">
            <X size={14} style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        {/* Fields */}
        <div
          className="rounded-lg p-3 mb-4 flex flex-col gap-3"
          style={{ backgroundColor: "rgba(0, 243, 255, 0.03)", border: "1px solid var(--border)" }}
        >
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Root path<span style={{ color: "var(--accent)" }}> *</span>
            </label>
            <input
              ref={inputRef}
              type="text"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              placeholder="C:\\"
              autoFocus
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                className="block text-[10px] font-medium uppercase tracking-wider mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Max depth
              </label>
              <input
                type="number"
                min="0"
                max="20"
                value={maxDepth}
                onChange={(e) => setMaxDepth(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
                placeholder="∞"
              />
            </div>
            <div>
              <label
                className="block text-[10px] font-medium uppercase tracking-wider mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Min interest
              </label>
              <select
                value={minInterest}
                onChange={(e) => setMinInterest(parseInt(e.target.value, 10))}
                className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              >
                {MIN_INTEREST_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Max read bytes
            </label>
            <input
              type="number"
              min="0"
              value={maxReadBytes}
              onChange={(e) => setMaxReadBytes(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              placeholder="2097152"
            />
          </div>
          <div>
            <label
              className="block text-[10px] font-medium uppercase tracking-wider mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Exclude paths
            </label>
            <input
              type="text"
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md text-xs font-mono input-field"
              placeholder="*/Windows/*, */node_modules/*"
            />
            <span className="text-[9px] mt-0.5 block" style={{ color: "var(--text-muted)", opacity: 0.7 }}>
              Comma-separated globs, e.g. */Windows/*, */Program Files/*
            </span>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            className="px-6 py-2 rounded-lg text-xs font-mono font-semibold btn-primary"
          >
            Start Scan
          </button>
        </div>
      </div>
    </div>
  );
}

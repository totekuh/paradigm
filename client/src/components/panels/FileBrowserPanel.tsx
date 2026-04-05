import React, { useCallback, useMemo, useState, useRef } from "react";
import { useActionTabStore, buildLsCommand, buildDrivesCommand, buildDownloadCommand, buildUploadCommand, UPLOAD_SIZE_WARN_MB, joinWindowsPath, type FileEntry, type FileBrowserState } from "../../stores/actionTabs";
import { useConnectionStore } from "../../stores/connection";
import { useToastStore } from "../../stores/toast";
import { ParadigmClient } from "../../api/client";
import { FolderOpen, File, ArrowUp, RefreshCw, HardDrive, Search, ChevronRight, ChevronDown, Copy, Loader2, Download, Upload } from "lucide-react";
import { addPendingDownload } from "../../lib/pendingDownloads";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { SnafflerScanDialog } from "../dialogs/SnafflerScanDialog";
import { runSnafflerScan } from "../../lib/snafflerScan";
import { useAgentStore } from "../../stores/agents";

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

// Pane resize handle (vertical divider between tree and table)
function PaneResizeHandle({ onResize, onDragStart }: { onResize: (delta: number) => void; onDragStart?: () => void }) {
  const dragging = useRef(false);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragging.current = true;
      if (onDragStart) onDragStart();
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
    [onResize, onDragStart],
  );

  return (
    <div
      onMouseDown={onMouseDown}
      style={{
        width: "4px",
        cursor: "col-resize",
        flexShrink: 0,
        backgroundColor: "var(--border)",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--border-bright)")}
      onMouseLeave={(e) => {
        if (!dragging.current) e.currentTarget.style.backgroundColor = "var(--border)";
      }}
    />
  );
}

// Format file size
function formatSize(bytes: number | null): string {
  if (bytes === null) return "--";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// Get file extension as type
function getFileType(name: string, isDir: boolean): string {
  if (isDir) return "dir";
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "file";
  return name.substring(dot + 1).toLowerCase();
}

// Get parent path
function getParentPath(path: string): string | null {
  // Normalize trailing backslash
  const p = path.endsWith("\\") && path.length > 3 ? path.slice(0, -1) : path;
  // Root drive (e.g. "C:\")
  if (/^[A-Za-z]:\\?$/.test(p)) return null;
  const lastSlash = p.lastIndexOf("\\");
  if (lastSlash < 0) return null;
  // If parent is drive root, keep trailing backslash
  if (lastSlash <= 2) return p.substring(0, lastSlash + 1);
  return p.substring(0, lastSlash);
}

// Build a folder tree from cache keys
interface TreeNode {
  name: string;
  fullPath: string;
  children: TreeNode[];
  cached: boolean;
}

function buildFolderTree(cache: Record<string, unknown>): TreeNode[] {
  const cachedPaths = Object.keys(cache);
  const roots: TreeNode[] = [];
  const nodeMap = new Map<string, TreeNode>();

  // Collect all paths and their ancestors
  const allPaths = new Set<string>();
  for (const p of cachedPaths) {
    allPaths.add(p);
    // Add all parent paths
    let cur = p;
    while (true) {
      const parent = getParentPath(cur);
      if (!parent || parent === cur) break;
      allPaths.add(parent);
      cur = parent;
    }
  }

  // Create nodes for all paths
  for (const p of allPaths) {
    const parts = p.split("\\").filter(Boolean);
    const name = parts.length > 0 ? parts[parts.length - 1] : p;
    nodeMap.set(p, {
      name: name || p,
      fullPath: p,
      children: [],
      cached: cachedPaths.includes(p),
    });
  }

  // Build tree relationships
  for (const [path, node] of nodeMap) {
    const parent = getParentPath(path);
    if (parent && nodeMap.has(parent)) {
      nodeMap.get(parent)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  // Sort children alphabetically
  const sortChildren = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    for (const n of nodes) sortChildren(n.children);
  };
  sortChildren(roots);

  return roots;
}

const COLUMNS = [
  { key: "name", label: "Name", minWidth: 80, defaultWidth: 280, align: "left" as const },
  { key: "size", label: "Size", minWidth: 50, defaultWidth: 90, align: "right" as const },
  { key: "type", label: "Type", minWidth: 40, defaultWidth: 60, align: "left" as const },
  { key: "modified", label: "Modified", minWidth: 80, defaultWidth: 160, align: "left" as const },
] as const;

interface FileBrowserPanelProps {
  agentId: string;
}

export function FileBrowserPanel({ agentId }: FileBrowserPanelProps) {
  const { fileBrowserTabs, removeFileBrowserTab, setFileBrowserPath, setFileBrowserPending } = useActionTabStore();
  const { serverUrl, token } = useConnectionStore();
  const { addToast } = useToastStore();

  const [filter, setFilter] = useState("");
  const [colWidths, setColWidths] = useState<number[]>(() => COLUMNS.map((c) => c.defaultWidth));
  const dragStart = useRef<number[]>([]);
  const [treeWidth, setTreeWidth] = useState(200);
  const treeWidthStart = useRef(200);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: FileEntry | null;
    treePath?: string;
  } | null>(null);
  const [snafflerTarget, setSnafflerTarget] = useState<string | null>(null);

  const browser: FileBrowserState | undefined = fileBrowserTabs[agentId];

  const pendingPaths = useRef(new Set<string>());

  const navigate = useCallback(async (path: string) => {
    // Check cache first
    const cached = fileBrowserTabs[agentId]?.cache[path];
    setFileBrowserPath(agentId, path);
    if (cached) return; // Already have data
    if (pendingPaths.current.has(path)) return; // Already fetching
    pendingPaths.current.add(path);
    // Enqueue a listing job
    setFileBrowserPending(agentId, path);
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.enqueue(agentId, buildLsCommand(path));
    } catch { /* socket handles it */ }
    finally { pendingPaths.current.delete(path); }
  }, [agentId, serverUrl, token, fileBrowserTabs, setFileBrowserPath, setFileBrowserPending]);

  const handleParent = useCallback(() => {
    if (!browser) return;
    const parent = getParentPath(browser.currentPath);
    if (parent) navigate(parent);
  }, [browser, navigate]);

  const handleRefresh = useCallback(async () => {
    if (!browser) return;
    setFileBrowserPending(agentId, browser.currentPath);
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.enqueue(agentId, buildLsCommand(browser.currentPath));
    } catch { /* socket handles it */ }
  }, [browser, agentId, serverUrl, token, setFileBrowserPending]);

  const handleDrives = useCallback(async () => {
    if (!browser) return;
    setFileBrowserPending(agentId, "__drives__");
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.enqueue(agentId, buildDrivesCommand());
    } catch { /* socket handles it */ }
  }, [browser, agentId, serverUrl, token, setFileBrowserPending]);

  const currentListing = browser?.cache[browser.currentPath];
  const isPending = browser?.pendingPath !== null;

  const filtered = useMemo<FileEntry[]>(() => {
    if (!currentListing) return [];
    if (!filter) return currentListing.entries;
    const lower = filter.toLowerCase();
    return currentListing.entries.filter((e) => e.name.toLowerCase().includes(lower));
  }, [currentListing, filter]);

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

  const handlePaneResize = useCallback((delta: number) => {
    setTreeWidth(Math.max(100, Math.min(400, treeWidthStart.current + delta)));
  }, []);

  const handlePaneDragStart = useCallback(() => {
    treeWidthStart.current = treeWidth;
  }, [treeWidth]);

  const gridTemplate = colWidths.map((w) => `${w}px`).join(" ");

  // Build tree from cache
  const treeRoots = useMemo(() => {
    if (!browser) return [];
    return buildFolderTree(browser.cache);
  }, [browser?.cache]);

  // Also add drive roots if drives are known
  const driveRoots = useMemo<TreeNode[]>(() => {
    if (!browser?.drives) return [];
    return browser.drives.map((d) => ({
      name: `${d.name}:\\`,
      fullPath: `${d.name}:\\`,
      children: [],
      cached: browser.cache[`${d.name}:\\`] !== undefined,
    }));
  }, [browser?.drives, browser?.cache]);

  const displayRoots = driveRoots.length > 0 ? driveRoots : treeRoots;

  const toggleExpand = useCallback((path: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }, []);

  const handleDownload = useCallback(async (path: string, size: number | null) => {
    const SIZE_LIMIT = 10 * 1024 * 1024; // 10 MB
    if (size !== null && size > SIZE_LIMIT) {
      const sizeMB = (size / (1024 * 1024)).toFixed(1);
      if (!window.confirm(`File is ${sizeMB} MB. Downloads over 10 MB may be slow or fail. Continue?`)) {
        return;
      }
    }
    try {
      const client = new ParadigmClient(serverUrl, token);
      const job = await client.enqueue(agentId, buildDownloadCommand(path));
      addPendingDownload(job.id);
      addToast("Download job queued", "success");
    } catch {
      addToast("Failed to queue download", "error");
    }
  }, [agentId, serverUrl, token, addToast]);

  const handleUpload = useCallback(async (targetDir: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const sizeMB = file.size / (1024 * 1024);
      if (sizeMB > UPLOAD_SIZE_WARN_MB) {
        if (!window.confirm(`File is ${sizeMB.toFixed(1)} MB. Uploads over ${UPLOAD_SIZE_WARN_MB} MB may be slow or fail. Continue?`)) {
          return;
        }
      }
      try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const base64 = btoa(binary);
        const remotePath = joinWindowsPath(targetDir, file.name);
        const client = new ParadigmClient(serverUrl, token);
        await client.enqueue(agentId, buildUploadCommand(remotePath, base64));
        addToast("Upload job queued", "success");
      } catch {
        addToast("Failed to queue upload", "error");
      }
    };
    input.click();
  }, [agentId, serverUrl, token, addToast]);

  const handleRowContextMenu = useCallback((e: React.MouseEvent, entry: FileEntry) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, entry });
  }, []);

  const handleTreeContextMenu = useCallback((e: React.MouseEvent, path: string) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      entry: null,
      treePath: path,
    });
  }, []);

  const contextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!contextMenu || !browser) return [];
    const entry = contextMenu.entry;

    // Tree node right-click — navigate, snaffler, refresh
    if (!entry && contextMenu.treePath) {
      const tp = contextMenu.treePath;
      return [
        {
          label: "Run Snaffler",
          icon: <Search size={12} />,
          onClick: () => setSnafflerTarget(tp),
        },
        {
          label: "Refresh",
          icon: <RefreshCw size={12} />,
          onClick: () => navigate(tp),
        },
      ];
    }

    // Background right-click (no entry) — upload to current directory
    if (!entry) {
      return [
        {
          label: "Upload here",
          icon: <Upload size={12} />,
          onClick: () => handleUpload(browser.currentPath),
        },
        {
          label: "Run Snaffler",
          icon: <Search size={12} />,
          onClick: () => setSnafflerTarget(browser.currentPath),
        },
        {
          label: "Refresh",
          icon: <RefreshCw size={12} />,
          onClick: () => handleRefresh(),
        },
      ];
    }

    const fullPath = joinWindowsPath(browser.currentPath, entry.name);
    const items: ContextMenuItem[] = [
      {
        label: "Copy path",
        icon: <Copy size={12} />,
        onClick: () => {
          navigator.clipboard?.writeText(fullPath);
          addToast("Path copied", "success");
        },
      },
    ];
    if (entry.isDir) {
      items.unshift({
        label: "Browse",
        icon: <FolderOpen size={12} />,
        onClick: () => navigate(fullPath),
      });
      items.push({
        label: "Upload here",
        icon: <Upload size={12} />,
        onClick: () => handleUpload(fullPath),
      });
      items.push({
        label: "Run Snaffler",
        icon: <Search size={12} />,
        onClick: () => setSnafflerTarget(fullPath),
      });
    } else {
      items.push({
        label: "Download",
        icon: <Download size={12} />,
        onClick: () => handleDownload(fullPath, entry.size),
      });
      items.push({
        label: "Upload here",
        icon: <Upload size={12} />,
        onClick: () => handleUpload(browser.currentPath),
      });
    }
    items.push({
      label: "Refresh",
      icon: <RefreshCw size={12} />,
      onClick: () => handleRefresh(),
    });
    return items;
  }, [contextMenu, browser, navigate, handleRefresh, handleDownload, handleUpload, addToast]);

  if (!browser) {
    return (
      <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
        <div className="flex flex-col items-center justify-center flex-1 gap-2">
          <FolderOpen size={20} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            No file browser active
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 px-4 py-1 border-b shrink-0"
        style={{ borderColor: "var(--border)" }}
      >
        <span className="text-[11px] font-mono truncate flex-1" style={{ color: "var(--text-secondary)" }}>
          Path: {browser.currentPath}
        </span>
        {isPending && (
          <Loader2 size={12} className="animate-spin" style={{ color: "var(--accent)" }} />
        )}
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
        <button
          className="p-1 rounded btn-ghost"
          onClick={handleParent}
          title="Parent directory"
          disabled={!getParentPath(browser.currentPath)}
        >
          <ArrowUp size={12} style={{ color: "var(--text-muted)" }} />
        </button>
        <button
          className="p-1 rounded btn-ghost"
          onClick={handleRefresh}
          title="Refresh"
        >
          <RefreshCw size={12} style={{ color: "var(--text-muted)" }} />
        </button>
        <button
          className="p-1 rounded btn-ghost"
          onClick={handleDrives}
          title="List drives"
        >
          <HardDrive size={12} style={{ color: "var(--text-muted)" }} />
        </button>
        <button
          className="text-[11px] px-2 py-0.5 rounded btn-ghost"
          style={{ color: "var(--text-muted)" }}
          onClick={() => removeFileBrowserTab(agentId)}
        >
          Close
        </button>
      </div>

      {/* Two-pane layout */}
      <div className="flex flex-1 min-h-0">
        {/* Tree view */}
        <div
          className="overflow-y-auto overflow-x-hidden py-1 shrink-0"
          style={{ width: treeWidth, borderRight: "1px solid var(--border)" }}
        >
          {displayRoots.length === 0 ? (
            <div className="px-3 py-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
              {isPending ? "Loading..." : "No folders cached"}
            </div>
          ) : (
            displayRoots.map((node) => (
              <TreeNodeItem
                key={node.fullPath}
                node={node}
                depth={0}
                currentPath={browser.currentPath}
                expandedNodes={expandedNodes}
                onToggle={toggleExpand}
                onNavigate={navigate}
                onNodeContextMenu={handleTreeContextMenu}
                cache={browser.cache}
              />
            ))
          )}
        </div>

        {/* Pane resize handle */}
        <PaneResizeHandle onResize={handlePaneResize} onDragStart={handlePaneDragStart} />

        {/* File table */}
        <div className="flex-1 flex flex-col min-w-0">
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

          {/* Error display */}
          {browser.error && (
            <div
              className="px-4 py-2 text-xs border-b"
              style={{ color: "var(--error)", borderColor: "var(--border)", backgroundColor: "rgba(239, 68, 68, 0.06)" }}
            >
              {browser.error}
              <button
                className="ml-2 underline"
                style={{ color: "var(--accent)" }}
                onClick={handleRefresh}
              >
                Retry
              </button>
            </div>
          )}

          {/* Rows */}
          <div
            className="flex-1 overflow-y-auto font-mono"
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ x: e.clientX, y: e.clientY, entry: null });
            }}
          >
            {/* '..' parent entry — always visible when not at root */}
            {getParentPath(browser.currentPath) && (
              <div
                className="grid px-4 py-0.5 text-xs row-accent-hover"
                style={{ gridTemplateColumns: gridTemplate, cursor: "pointer" }}
                onDoubleClick={handleParent}
              >
                <span className="truncate flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                  <FolderOpen size={12} style={{ color: "var(--accent)", flexShrink: 0 }} />
                  ..
                </span>
                <span className="text-right" style={{ color: "var(--text-muted)" }}>--</span>
                <span style={{ color: "var(--text-muted)" }}>dir</span>
                <span style={{ color: "var(--text-muted)" }}></span>
              </div>
            )}
            {!currentListing && !browser.error ? (
              <div className="flex flex-col items-center justify-center py-8 gap-2">
                {isPending ? (
                  <>
                    <Loader2 size={16} className="animate-spin" style={{ color: "var(--accent)" }} />
                    <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>Loading directory...</span>
                  </>
                ) : (
                  <>
                    <FolderOpen size={16} style={{ color: "var(--text-muted)", opacity: 0.4 }} />
                    <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>No listing available</span>
                  </>
                )}
              </div>
            ) : currentListing && filtered.length === 0 ? (
              <div className="px-4 py-4 text-[11px]" style={{ color: "var(--text-muted)" }}>
                {filter ? "No matches" : "Directory is empty"}
              </div>
            ) : (
              filtered.map((entry, i) => (
                <div
                  key={`${entry.name}-${i}`}
                  className="grid px-4 py-0.5 text-xs row-accent-hover"
                  style={{ gridTemplateColumns: gridTemplate, cursor: entry.isDir ? "pointer" : undefined }}
                  onDoubleClick={() => entry.isDir && navigate(joinWindowsPath(browser.currentPath, entry.name))}
                  onContextMenu={(e) => handleRowContextMenu(e, entry)}
                >
                  <span className="truncate flex items-center gap-1.5" style={{ color: entry.isDir ? "var(--accent)" : "var(--text-secondary)" }}>
                    {entry.isDir
                      ? <FolderOpen size={12} style={{ color: "var(--accent)", flexShrink: 0 }} />
                      : <File size={12} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                    }
                    {entry.name}{entry.isDir ? "/" : ""}
                  </span>
                  <span className="text-right" style={{ color: "var(--text-muted)" }}>
                    {entry.isDir ? "--" : formatSize(entry.size)}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>{getFileType(entry.name, entry.isDir)}</span>
                  <span style={{ color: "var(--text-muted)" }}>{entry.lastModified}</span>
                </div>
              ))
            )}
          </div>
        </div>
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

      {/* Snaffler scan dialog */}
      {snafflerTarget && (
        <SnafflerScanDialog
          defaultPath={snafflerTarget}
          onStart={(config) => {
            const agents = useAgentStore.getState().agents;
            const agent = agents.find((a) => a.id === agentId);
            const label = agent ? `${agent.username}@${agent.hostname}` : agentId.slice(0, 8);
            const { serverUrl: sUrl, token: tok } = useConnectionStore.getState();
            runSnafflerScan(agentId, label, config, sUrl, tok).catch(() => {});
          }}
          onClose={() => setSnafflerTarget(null)}
        />
      )}
    </div>
  );
}

// Tree node component
function TreeNodeItem({
  node,
  depth,
  currentPath,
  expandedNodes,
  onToggle,
  onNavigate,
  onNodeContextMenu,
  cache,
}: {
  node: TreeNode;
  depth: number;
  currentPath: string;
  expandedNodes: Set<string>;
  onToggle: (path: string) => void;
  onNavigate: (path: string) => void;
  onNodeContextMenu?: (e: React.MouseEvent, path: string) => void;
  cache: Record<string, unknown>;
}) {
  const isActive = currentPath === node.fullPath;
  const hasChildren = node.children.length > 0;
  // Also check if cached dir has subdirectories listed
  const listing = cache[node.fullPath] as { entries: FileEntry[] } | undefined;
  const hasSubdirs = hasChildren || (listing?.entries.some((e) => e.isDir) ?? false);
  const isExpanded = expandedNodes.has(node.fullPath);

  // Build child nodes: include tree children + any cached subdirectories not yet in tree
  const childNodes = useMemo(() => {
    const known = new Set(node.children.map((c) => c.fullPath));
    const extra: TreeNode[] = [];
    if (listing) {
      for (const e of listing.entries) {
        if (!e.isDir) continue;
        const childPath = joinWindowsPath(node.fullPath, e.name);
        if (!known.has(childPath)) {
          extra.push({
            name: e.name,
            fullPath: childPath,
            children: [],
            cached: cache[childPath] !== undefined,
          });
        }
      }
    }
    const all = [...node.children, ...extra];
    all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return all;
  }, [node.children, listing, node.fullPath, cache]);

  return (
    <>
      <div
        className="flex items-center gap-0.5 px-1 py-px cursor-pointer text-[11px] font-mono row-accent-hover"
        style={{
          paddingLeft: `${depth * 12 + 4}px`,
          backgroundColor: isActive ? "var(--bg-elevated)" : undefined,
        }}
        onClick={() => {
          onNavigate(node.fullPath);
          if (!isExpanded && hasSubdirs) onToggle(node.fullPath);
        }}
        onContextMenu={(e) => {
          if (onNodeContextMenu) {
            e.preventDefault();
            e.stopPropagation();
            onNodeContextMenu(e, node.fullPath);
          }
        }}
      >
        {hasSubdirs ? (
          <span
            className="shrink-0"
            onClick={(e) => { e.stopPropagation(); onToggle(node.fullPath); }}
            style={{ width: 12 }}
          >
            {isExpanded
              ? <ChevronDown size={10} style={{ color: "var(--text-muted)" }} />
              : <ChevronRight size={10} style={{ color: "var(--text-muted)" }} />
            }
          </span>
        ) : (
          <span style={{ width: 12 }} />
        )}
        <FolderOpen size={10} className="shrink-0" style={{ color: node.cached ? "var(--accent)" : "var(--text-muted)" }} />
        <span
          className="truncate"
          style={{ color: node.cached ? "var(--accent)" : "var(--text-muted)" }}
        >
          {node.name}
        </span>
      </div>
      {isExpanded && childNodes.map((child) => (
        <TreeNodeItem
          key={child.fullPath}
          node={child}
          depth={depth + 1}
          currentPath={currentPath}
          expandedNodes={expandedNodes}
          onToggle={onToggle}
          onNavigate={onNavigate}
          onNodeContextMenu={onNodeContextMenu}
          cache={cache}
        />
      ))}
    </>
  );
}

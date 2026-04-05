import React, { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";

export interface ContextMenuItem {
  label: string;
  icon?: React.ReactNode;
  color?: string;
  onClick?: () => void;
  children?: ContextMenuItem[];
  isSeparator?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<number | null>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", keyHandler);
    };
  }, [onClose]);

  // Adjust position to keep menu on screen
  const adjustedX = Math.min(x, window.innerWidth - 180);
  const adjustedY = Math.min(y, window.innerHeight - items.length * 32 - 16);

  return (
    <div
      ref={ref}
      className="fixed z-[10001] py-1 rounded-lg context-menu-in"
      style={{
        left: adjustedX,
        top: adjustedY,
        backgroundColor: "var(--bg-elevated)",
        border: "1px solid var(--border-bright)",
        boxShadow: "0 8px 32px rgba(0,0,0,0.6), 0 0 1px rgba(255,255,255,0.1)",
        minWidth: "160px",
      }}
    >
      {items.map((item, i) =>
        item.isSeparator ? (
          <div
            key={i}
            className="my-1 mx-2"
            style={{ height: 1, backgroundColor: "var(--border-bright)" }}
          />
        ) : (
        <div
          key={i}
          className="relative"
          onMouseEnter={() => item.children ? setActiveSubmenu(i) : setActiveSubmenu(null)}
        >
          <button
            className="flex items-center gap-2 w-full px-3 py-1.5 text-xs font-mono text-left transition-colors duration-100"
            style={{ color: item.color || "var(--text-primary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--row-hover)";
            }}
            onMouseLeave={(e) => {
              if (!item.children || activeSubmenu !== i) {
                e.currentTarget.style.backgroundColor = "transparent";
              }
            }}
            onClick={() => {
              if (!item.children && item.onClick) {
                item.onClick();
                onClose();
              }
            }}
          >
            {item.icon}
            <span className="flex-1">{item.label}</span>
            {item.children && <ChevronRight size={10} style={{ color: "var(--text-muted)" }} />}
          </button>

          {/* Submenu */}
          {item.children && activeSubmenu === i && (
            <Submenu items={item.children} onClose={onClose} />
          )}
        </div>
        )
      )}
    </div>
  );
}

function Submenu({ items, onClose, depth = 0 }: { items: ContextMenuItem[]; onClose: () => void; depth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [flipLeft, setFlipLeft] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<number | null>(null);

  useEffect(() => {
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      if (rect.right > window.innerWidth) setFlipLeft(true);
    }
  }, []);

  return (
    <div
      ref={ref}
      className={`absolute z-[${10002 + depth}] py-1 rounded-lg`}
      style={{
        top: 0,
        [flipLeft ? "right" : "left"]: "100%",
        backgroundColor: "var(--bg-elevated)",
        border: "1px solid var(--border-bright)",
        boxShadow: "0 8px 32px rgba(0,0,0,0.6), 0 0 1px rgba(255,255,255,0.1)",
        minWidth: "160px",
        zIndex: 10002 + depth,
      }}
    >
      {items.map((item, i) =>
        item.isSeparator ? (
          <div
            key={i}
            className="my-1 mx-2"
            style={{ height: 1, backgroundColor: "var(--border-bright)" }}
          />
        ) : (
        <div
          key={i}
          className="relative"
          onMouseEnter={() => item.children ? setActiveSubmenu(i) : setActiveSubmenu(null)}
        >
          <button
            className="flex items-center gap-2 w-full px-3 py-1.5 text-xs font-mono text-left transition-colors duration-100"
            style={{ color: item.color || "var(--text-primary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--row-hover)";
            }}
            onMouseLeave={(e) => {
              if (!item.children || activeSubmenu !== i) {
                e.currentTarget.style.backgroundColor = "transparent";
              }
            }}
            onClick={() => {
              if (!item.children && item.onClick) {
                item.onClick();
                onClose();
              }
            }}
          >
            {item.icon}
            <span className="flex-1">{item.label}</span>
            {item.children && <ChevronRight size={10} style={{ color: "var(--text-muted)" }} />}
          </button>

          {item.children && activeSubmenu === i && (
            <Submenu items={item.children} onClose={onClose} depth={depth + 1} />
          )}
        </div>
        )
      )}
    </div>
  );
}

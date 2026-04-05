import React, { useCallback, useRef, useState } from "react";

interface DragDividerProps {
  onResize: (fraction: number) => void;
}

export function DragDivider({ onResize }: DragDividerProps) {
  const dragging = useRef(false);
  const [active, setActive] = useState(false);
  const [hovered, setHovered] = useState(false);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      setActive(true);

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const containerTop = 0;
        const containerHeight = window.innerHeight;
        const fraction = Math.min(Math.max((ev.clientY - containerTop) / containerHeight, 0.15), 0.85);
        onResize(fraction);
      };

      const onMouseUp = () => {
        dragging.current = false;
        setActive(false);
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [onResize],
  );

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { if (!dragging.current) setHovered(false); }}
      className="shrink-0 relative transition-all duration-150"
      style={{
        height: active || hovered ? "3px" : "1px",
        cursor: "row-resize",
        background: active
          ? "var(--accent)"
          : hovered
            ? "var(--accent-dim)"
            : "var(--border-bright)",
        boxShadow: active
          ? "0 0 10px var(--accent-glow-strong), 0 0 4px var(--accent-glow)"
          : hovered
            ? "0 0 6px var(--accent-glow)"
            : undefined,
      }}
    />
  );
}

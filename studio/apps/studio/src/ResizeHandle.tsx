import { useRef } from "react";

interface ResizeHandleProps {
  orientation: "vertical" | "horizontal";
  onDrag: (delta: number) => void;
  onDoubleClick?: () => void;
  title?: string;
}

/**
 * Drag handle between panes.  `vertical` is a vertical bar that changes
 * widths (drag horizontally); `horizontal` is a horizontal bar that changes
 * heights (drag vertically).  Uses pointer capture so dragging stays smooth
 * even over Monaco / Cytoscape.
 */
export function ResizeHandle({
  orientation,
  onDrag,
  onDoubleClick,
  title,
}: ResizeHandleProps) {
  const lastPos = useRef<number | null>(null);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    lastPos.current = orientation === "vertical" ? event.clientX : event.clientY;
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (lastPos.current === null) return;
    const pos = orientation === "vertical" ? event.clientX : event.clientY;
    const delta = pos - lastPos.current;
    if (delta !== 0) {
      lastPos.current = pos;
      onDrag(delta);
    }
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    if (lastPos.current === null) return;
    lastPos.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
  };

  return (
    <div
      className={`resize-handle ${orientation}`}
      role="separator"
      aria-orientation={orientation}
      title={title ?? "Потяните, чтобы изменить размер · двойной клик — сбросить"}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={onDoubleClick}
    >
      <span className="resize-grip" />
    </div>
  );
}

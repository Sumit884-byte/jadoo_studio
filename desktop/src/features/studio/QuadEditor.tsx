import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { Quad } from "../../deviceSwap/geometry";

/** Fingertip reach around a corner, and the smallest readable ring and label, in screen pixels. */
const TOUCH_PX = 22;
const RING_PX = 7;
const LABEL_PX = 11;

const NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];

interface Props {
  width: number;
  height: number;
  quad: Quad;
  onChange: (quad: Quad) => void;
}

/** Four draggable corners over a picture. Coordinates are picture pixels. */
export function QuadEditor({ width, height, quad, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(-1);
  const grab = useRef({ x: 0, y: 0 });
  const [shownWidth, setShownWidth] = useState(width);
  const unit = Math.max(width, height) / 100;
  /** Picture pixels per screen pixel. */
  const px = width / Math.max(1, shownWidth);
  const ring = Math.max(unit * 1.5, RING_PX * px);
  const label = Math.max(unit * 1.7, LABEL_PX * px);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const watch = new ResizeObserver(() => setShownWidth(svg.clientWidth || svg.getBoundingClientRect().width));
    watch.observe(svg);
    return () => watch.disconnect();
  }, []);

  const toPicture = (e: PointerEvent, svg: SVGSVGElement) => {
    const box = svg.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * width, y: ((e.clientY - box.top) / box.height) * height };
  };

  const onPointerDown = (e: PointerEvent) => {
    const svg = svgRef.current;
    if (!svg || dragging.current >= 0) return;
    const at = toPicture(e, svg);
    // Touch areas overlap on a small phone in the picture, so take the closest corner.
    const far = quad.map((p) => Math.hypot(p.x - at.x, p.y - at.y));
    const index = far.indexOf(Math.min(...far));
    dragging.current = index;
    // Keep the gap between finger and corner: it does not jump, and it stays visible.
    grab.current = { x: quad[index].x - at.x, y: quad[index].y - at.y };
    svg.setPointerCapture(e.pointerId);
  };

  const release = () => {
    dragging.current = -1;
  };

  const move = (index: number, x: number, y: number) => {
    const next = quad.map((p) => ({ ...p })) as Quad;
    // Corners may sit outside the picture when the device is cut off by the frame.
    next[index] = {
      x: Math.min(width * 1.4, Math.max(-width * 0.4, x)),
      y: Math.min(height * 1.4, Math.max(-height * 0.4, y)),
    };
    onChange(next);
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (dragging.current < 0 || !svg) return;
    const at = toPicture(e, svg);
    move(dragging.current, at.x + grab.current.x, at.y + grab.current.y);
  };

  const onKeyDown = (index: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!by) return;
    e.preventDefault();
    move(index, quad[index].x + by[0], quad[index].y + by[1]);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute inset-0 size-full touch-none overflow-visible"
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <polygon
        points={quad.map((p) => `${p.x},${p.y}`).join(" ")}
        className="fill-primary/10 stroke-primary"
        strokeWidth={Math.max(unit * 0.2, px)}
      />
      {quad.map((p, i) => (
        <g
          key={NAMES[i]}
          role="button"
          tabIndex={0}
          aria-label={`${NAMES[i]} corner. Arrow keys move it.`}
          className="pointer-events-auto cursor-grab outline-none [&:focus-visible>circle.stroke-primary]:stroke-white"
          onKeyDown={onKeyDown(i)}
          onPointerDown={onPointerDown}
        >
          <circle cx={p.x} cy={p.y} r={Math.max(ring, TOUCH_PX * px)} className="fill-transparent" />
          <circle cx={p.x} cy={p.y} r={ring} className="fill-transparent stroke-primary" strokeWidth={ring * 0.2} />
          <circle cx={p.x} cy={p.y} r={ring * 0.17} className="fill-white" />
          <text x={p.x} y={p.y - ring * 1.45} textAnchor="middle" fontSize={label} className="fill-white select-none" stroke="#000" strokeWidth={label * 0.2} paintOrder="stroke">
            {NAMES[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

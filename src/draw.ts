import { CHAMBERS, type ChamberId, type Point } from "./types";

const INK: Record<ChamberId, string> = {
  signal: "#e4b15a",
  state: "#e07a5f",
  ingress: "#7eb8d4",
  egress: "#8fbf9f",
  store: "#c4b4e0",
};

export type TrailPoint = Point & { chamber: ChamberId };

type DrawArgs = {
  anchors: Record<ChamberId, Point> | null;
  wrist: Point | null;
  active: ChamberId;
  pressing: boolean;
  time: number;
  reducedMotion: boolean;
  rehearse: boolean;
  trail: TrailPoint[];
  preview?: boolean;
};

export function drawScan(ctx: CanvasRenderingContext2D, width: number, height: number, args: DrawArgs): void {
  ctx.clearRect(0, 0, width, height);
  if (args.preview) drawHostPreview(ctx, width, height);
  else if (args.rehearse) drawSilhouette(ctx, width, height);
  if (!args.anchors) return;

  const anchors = args.anchors;
  const torso = anchors.state;
  const span = Math.hypot(anchors.egress.x - anchors.ingress.x, anchors.egress.y - anchors.ingress.y) * 0.55;
  drawSweep(ctx, anchors, args.time, args.reducedMotion);
  drawAperture(ctx, torso, Math.max(span, 70), args.time, args.reducedMotion);

  for (const chamber of CHAMBERS) {
    const point = anchors[chamber.id];
    const on = chamber.id === args.active;
    drawChamber(ctx, point, INK[chamber.id], chamber.name, on, args.pressing && on);
  }

  if (args.trail.length > 1) drawTrail(ctx, args.trail);
  if (args.wrist) {
    ctx.beginPath();
    ctx.fillStyle = INK[args.active];
    ctx.arc(args.wrist.x, args.wrist.y, args.pressing ? 9 : 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHostPreview(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const y0 = height * 0.04;
  const span = height * 0.5;
  const cy = (t: number) => y0 + span * t;
  const cx = width * 0.5;
  const deskY = cy(0.78);
  const ink = "rgba(243, 239, 230, 0.86)";
  const faint = "rgba(243, 239, 230, 0.4)";
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.6;

  const glow = ctx.createRadialGradient(cx, cy(0.36), 12, cx, cy(0.36), span * 0.7);
  glow.addColorStop(0, "rgba(228, 177, 90, 0.18)");
  glow.addColorStop(1, "rgba(228, 177, 90, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(cx, cy(0.4), width * 0.28, span * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width * 0.1, deskY);
  ctx.lineTo(width * 0.9, deskY);
  ctx.lineTo(width * 0.94, cy(0.92));
  ctx.lineTo(width * 0.06, cy(0.92));
  ctx.closePath();
  ctx.fillStyle = "rgba(243, 239, 230, 0.04)";
  ctx.fill();
  ctx.strokeStyle = faint;
  ctx.stroke();

  ctx.strokeStyle = ink;
  const headRx = span * 0.09;
  ctx.beginPath();
  ctx.ellipse(cx, cy(0.16), headRx * 0.86, headRx, 0, 0, Math.PI * 2);
  ctx.moveTo(cx, cy(0.26));
  ctx.lineTo(cx, cy(0.33));
  ctx.moveTo(cx - width * 0.08, cy(0.36));
  ctx.lineTo(cx + width * 0.08, cy(0.36));
  ctx.moveTo(cx - width * 0.055, cy(0.36));
  ctx.lineTo(cx - width * 0.04, cy(0.68));
  ctx.moveTo(cx + width * 0.055, cy(0.36));
  ctx.lineTo(cx + width * 0.04, cy(0.68));
  ctx.moveTo(cx - width * 0.08, cy(0.36));
  ctx.quadraticCurveTo(cx - width * 0.18, cy(0.55), cx - width * 0.13, deskY);
  ctx.moveTo(cx + width * 0.08, cy(0.36));
  ctx.quadraticCurveTo(cx + width * 0.18, cy(0.55), cx + width * 0.13, deskY);
  const screenTop = deskY - span * 0.16;
  ctx.moveTo(cx - width * 0.045, deskY);
  ctx.lineTo(cx - width * 0.045, screenTop);
  ctx.lineTo(cx + width * 0.045, screenTop);
  ctx.lineTo(cx + width * 0.045, deskY);
  ctx.moveTo(cx - width * 0.06, deskY);
  ctx.lineTo(cx + width * 0.06, deskY);
  ctx.stroke();
  ctx.restore();
}

function drawSilhouette(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const px = (part: number) => width * part;
  const py = (part: number) => height * part;
  const head = Math.min(width, height) * 0.05;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "rgba(243, 239, 230, 0.28)";
  ctx.fillStyle = "rgba(243, 239, 230, 0.04)";

  ctx.beginPath();
  ctx.moveTo(px(0.1), py(0.58));
  ctx.lineTo(px(0.9), py(0.58));
  ctx.lineTo(px(0.94), py(0.66));
  ctx.lineTo(px(0.06), py(0.66));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeRect(px(0.4), py(0.36), px(0.2), py(0.36));
  ctx.beginPath();
  ctx.moveTo(px(0.36), py(0.72));
  ctx.lineTo(px(0.66), py(0.72));
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(px(0.5), py(0.22), head, head * 1.22, 0, 0, Math.PI * 2);
  ctx.moveTo(px(0.45), py(0.32));
  ctx.lineTo(px(0.43), py(0.68));
  ctx.lineTo(px(0.57), py(0.68));
  ctx.lineTo(px(0.55), py(0.32));
  ctx.closePath();
  ctx.moveTo(px(0.45), py(0.38));
  ctx.quadraticCurveTo(px(0.34), py(0.42), px(0.28), py(0.46));
  ctx.moveTo(px(0.55), py(0.38));
  ctx.quadraticCurveTo(px(0.66), py(0.42), px(0.72), py(0.46));
  ctx.stroke();
  ctx.restore();
}

function drawAperture(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  time: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.strokeStyle = "rgba(228, 177, 90, 0.35)";
  ctx.lineWidth = 1;
  for (const scale of [0.55, 0.85, 1.15]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * scale, radius * scale * 1.25, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  const sweep = reducedMotion ? 0.35 : (time % 4200) / 4200;
  ctx.strokeStyle = "rgba(228, 177, 90, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, sweep * Math.PI * 2, sweep * Math.PI * 2 + 0.7);
  ctx.stroke();
  ctx.restore();
}

function drawSweep(
  ctx: CanvasRenderingContext2D,
  anchors: Record<ChamberId, Point>,
  time: number,
  reducedMotion: boolean,
): void {
  const top = anchors.signal.y - 24;
  const bottom = anchors.store.y + 28;
  const progress = reducedMotion ? 0.45 : (Math.sin(time / 900) + 1) / 2;
  const y = top + (bottom - top) * progress;
  const left = Math.min(anchors.ingress.x, anchors.egress.x) - 16;
  const right = Math.max(anchors.ingress.x, anchors.egress.x) + 16;
  const gradient = ctx.createLinearGradient(left, y, right, y);
  gradient.addColorStop(0, "rgba(228, 177, 90, 0)");
  gradient.addColorStop(0.5, "rgba(228, 177, 90, 0.85)");
  gradient.addColorStop(1, "rgba(228, 177, 90, 0)");
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(right, y);
  ctx.stroke();
}

function drawChamber(
  ctx: CanvasRenderingContext2D,
  point: Point,
  color: string,
  label: string,
  active: boolean,
  pressing: boolean,
): void {
  ctx.beginPath();
  ctx.lineWidth = active ? 2 : 1;
  ctx.strokeStyle = color;
  ctx.globalAlpha = active ? 1 : 0.55;
  ctx.arc(point.x, point.y, pressing ? 22 : active ? 16 : 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  const text = label.toUpperCase();
  ctx.font = "12px 'DM Mono', ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const pad = 7;
  const pillWidth = ctx.measureText(text).width + pad * 2;
  const pillHeight = 18;
  const pillY = Math.max(8, point.y - (active ? 36 : 26));
  ctx.fillStyle = active ? "rgba(9, 8, 7, 0.82)" : "rgba(9, 8, 7, 0.62)";
  ctx.beginPath();
  ctx.roundRect(point.x - pillWidth / 2, pillY, pillWidth, pillHeight, 9);
  ctx.fill();
  ctx.fillStyle = active ? "#f3efe6" : "rgba(243, 239, 230, 0.8)";
  ctx.fillText(text, point.x, pillY + pillHeight / 2);
  ctx.textBaseline = "alphabetic";
}

function drawTrail(ctx: CanvasRenderingContext2D, trail: TrailPoint[]): void {
  for (let index = 1; index < trail.length; index += 1) {
    const prev = trail[index - 1];
    const next = trail[index];
    ctx.strokeStyle = INK[next.chamber];
    ctx.globalAlpha = index / trail.length;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

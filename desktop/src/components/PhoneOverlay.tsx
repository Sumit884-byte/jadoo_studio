import type { HandTrackingResult } from "../tracking/types";
import { toMirroredPreviewAnchor } from "../tracking/phoneAnchor";

interface Props {
  tracking: HandTrackingResult | null;
  showWatermark: boolean;
}

function lockClock(now: Date): { time: string; date: string } {
  return {
    time: now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: false }),
    date: now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
  };
}

export function PhoneOverlay({ tracking, showWatermark }: Props) {
  const raw = tracking?.phoneAnchor;
  if (!raw) return null;

  const anchor = toMirroredPreviewAnchor(raw);
  const left = `${anchor.x * 100}%`;
  const top = `${anchor.y * 100}%`;
  const rot = `${(anchor.rotationRad * 180) / Math.PI}deg`;
  const pitch = `${(anchor.pitchRad * 180) / Math.PI}deg`;
  const roll = `${(anchor.rollRad * 180) / Math.PI}deg`;
  const widthPct = anchor.scale * 100;
  const { time, date } = lockClock(new Date());

  return (
    <div
      className="phone-overlay"
      style={{
        left,
        top,
        width: `${widthPct}%`,
        transform: `translate(-50%, -50%) rotate(${rot})`,
      }}
      aria-hidden
    >
      <div className="phone-contact-shadow" />
      <div
        className="phone-rig"
        style={{
          transform: `perspective(240px) rotateX(${pitch}) rotateY(${roll})`,
        }}
      >
        <span className="phone-btn phone-btn-silent" />
        <span className="phone-btn phone-btn-vol phone-btn-vol-up" />
        <span className="phone-btn phone-btn-vol phone-btn-vol-down" />
        <span className="phone-btn phone-btn-power" />
        <div className="phone-chassis">
          <div className="phone-glass">
            <div className="phone-wallpaper" />
            <div className="phone-island">
              <span className="phone-lens" />
            </div>
            <div className="phone-lock">
              <div className="phone-lock-time">{time}</div>
              <div className="phone-lock-date">{date}</div>
            </div>
            {showWatermark ? <span className="phone-screen-mark">Jadoo Studio</span> : null}
            <div className="phone-dock">
              <span className="phone-tool" />
              <span className="phone-tool" />
            </div>
            <div className="phone-home-bar" />
            <div className="phone-specular" />
          </div>
        </div>
      </div>
    </div>
  );
}

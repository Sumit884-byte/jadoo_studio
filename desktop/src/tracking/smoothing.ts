import { OneEuroFilter, unwrapAngle } from "./oneEuro";
import type { PhoneAnchor } from "./phoneAnchor";

/**
 * One Euro on each pose channel. Position tracks faster than rotation
 * so a moving hand stays locked without the phone spinning.
 */
export class AnchorSmoother {
  private x: OneEuroFilter;
  private y: OneEuroFilter;
  private scale: OneEuroFilter;
  private rot: OneEuroFilter;
  private pitch: OneEuroFilter;
  private roll: OneEuroFilter;
  private lastRot = 0;
  private lastPitch = 0;
  private lastRoll = 0;
  private primed = false;

  constructor(strength: number) {
    const s = Math.min(1, Math.max(0.15, strength));
    this.x = new OneEuroFilter(1.15 * s, 0.007);
    this.y = new OneEuroFilter(1.15 * s, 0.007);
    this.scale = new OneEuroFilter(0.85 * s, 0.004);
    this.rot = new OneEuroFilter(0.65 * s, 0.003);
    this.pitch = new OneEuroFilter(0.7 * s, 0.003);
    this.roll = new OneEuroFilter(0.7 * s, 0.003);
  }

  reset(): void {
    this.x.reset();
    this.y.reset();
    this.scale.reset();
    this.rot.reset();
    this.pitch.reset();
    this.roll.reset();
    this.primed = false;
  }

  smooth(next: PhoneAnchor, timestampMs = 0): PhoneAnchor {
    const rotIn = this.primed ? unwrapAngle(next.rotationRad, this.lastRot) : next.rotationRad;
    const pitchIn = this.primed ? unwrapAngle(next.pitchRad, this.lastPitch) : next.pitchRad;
    const rollIn = this.primed ? unwrapAngle(next.rollRad, this.lastRoll) : next.rollRad;

    const smoothed: PhoneAnchor = {
      x: this.x.filter(next.x, timestampMs),
      y: this.y.filter(next.y, timestampMs),
      scale: this.scale.filter(next.scale, timestampMs),
      rotationRad: this.rot.filter(rotIn, timestampMs),
      pitchRad: this.pitch.filter(pitchIn, timestampMs),
      rollRad: this.roll.filter(rollIn, timestampMs),
    };
    this.lastRot = smoothed.rotationRad;
    this.lastPitch = smoothed.pitchRad;
    this.lastRoll = smoothed.rollRad;
    this.primed = true;
    return smoothed;
  }
}

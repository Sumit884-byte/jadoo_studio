import { describe, expect, it } from "vitest";
import { thenarWebOrigin } from "./palmBasis";
import {
  deviceGripWidth,
  isPhoneHoldPose,
  isPlausiblePalmPresentation,
  landmarksToPhoneAnchor,
  toMirroredPreviewAnchor,
} from "./phoneAnchor";
import type { HandLandmark } from "./types";

function openPalm(): HandLandmark[] {
  const pts: [number, number][] = [
    [0.45, 0.72],
    [0.42, 0.65],
    [0.44, 0.58],
    [0.46, 0.52],
    [0.48, 0.46],
    [0.5, 0.62],
    [0.52, 0.55],
    [0.54, 0.48],
    [0.56, 0.42],
    [0.48, 0.63],
    [0.5, 0.56],
    [0.52, 0.49],
    [0.54, 0.4],
    [0.46, 0.64],
    [0.47, 0.57],
    [0.48, 0.5],
    [0.49, 0.44],
    [0.42, 0.65],
    [0.41, 0.58],
    [0.4, 0.51],
    [0.39, 0.45],
  ];
  return pts.map(([x, y]) => ({ x, y, z: 0 }));
}

function cGrip(): HandLandmark[] {
  const lm = openPalm();
  const curl = (tip: number, mcp: number, amount: number) => {
    lm[tip] = {
      ...lm[tip],
      x: lm[tip].x * (1 - amount) + lm[mcp].x * amount,
      y: lm[tip].y * (1 - amount) + lm[mcp].y * amount,
    };
  };
  curl(8, 5, 0.55);
  curl(12, 9, 0.55);
  curl(16, 13, 0.55);
  curl(20, 17, 0.4);
  return lm;
}

function scalePalm(landmarks: HandLandmark[], factor: number): HandLandmark[] {
  const cx = 0.48;
  const cy = 0.55;
  return landmarks.map((lm) => ({
    x: cx + (lm.x - cx) * factor,
    y: cy + (lm.y - cy) * factor,
    z: lm.z,
  }));
}

describe("phone anchor", () => {
  it("accepts a C-grip and rejects a flat wave", () => {
    expect(isPlausiblePalmPresentation(openPalm())).toBe(true);
    expect(isPhoneHoldPose(openPalm())).toBe(false);
    expect(landmarksToPhoneAnchor(openPalm())).toBeNull();
    const lm = cGrip();
    expect(isPhoneHoldPose(lm)).toBe(true);
    const anchor = landmarksToPhoneAnchor(lm);
    expect(anchor).not.toBeNull();
    expect(anchor!.scale).toBeGreaterThan(0.03);
    expect(anchor!.scale).toBeLessThan(0.22);
    expect(anchor!.pitchRad).toBeCloseTo(0, 5);
    expect(anchor!.rollRad).toBeCloseTo(0, 5);
  });

  it("judges the grip the same way on a 16:9 frame", () => {
    const aspect = 16 / 9;
    const wide = (lm: HandLandmark[]) => lm.map((p) => ({ ...p, y: p.y * aspect }));
    const square = landmarksToPhoneAnchor(cGrip())!;
    const framed = landmarksToPhoneAnchor(wide(cGrip()), null, { aspect })!;
    expect(framed).not.toBeNull();
    expect(framed.scale).toBeCloseTo(square.scale, 5);
    expect(framed.y / aspect).toBeCloseTo(square.y, 5);
    expect(landmarksToPhoneAnchor(wide(openPalm()), null, { aspect })).toBeNull();
  });

  it("scales the phone with apparent hand size", () => {
    const near = landmarksToPhoneAnchor(scalePalm(cGrip(), 1.8));
    const far = landmarksToPhoneAnchor(scalePalm(cGrip(), 0.55));
    expect(near).not.toBeNull();
    expect(far).not.toBeNull();
    expect(near!.scale).toBeGreaterThan(far!.scale * 1.5);
    expect(far!.scale).toBeLessThan(near!.scale);
  });

  it("uses a 6.1″ phone-to-palm ratio and honors a selfie profile", () => {
    const defaultScale = landmarksToPhoneAnchor(cGrip())!.scale;
    const wide = landmarksToPhoneAnchor(cGrip(), {
      palmWidthNorm: 0.1,
      palmLengthNorm: 0.1,
      handSpanNorm: 0.2,
      phoneWidthPerPalmWidth: 1.1,
      capturedAt: "2026-01-01T00:00:00.000Z",
    })!.scale;
    const narrow = landmarksToPhoneAnchor(cGrip(), {
      palmWidthNorm: 0.1,
      palmLengthNorm: 0.1,
      handSpanNorm: 0.2,
      phoneWidthPerPalmWidth: 0.55,
      capturedAt: "2026-01-01T00:00:00.000Z",
    })!.scale;
    expect(wide).toBeGreaterThan(defaultScale);
    expect(narrow).toBeLessThan(defaultScale);
  });

  it("keeps the body in the thenar web instead of on the fingertips", () => {
    const lm = cGrip();
    const anchor = landmarksToPhoneAnchor(lm);
    expect(anchor).not.toBeNull();
    const thenar = thenarWebOrigin(lm);
    const tip = lm[12];
    const dThenar = Math.hypot(anchor!.x - thenar.x, anchor!.y - thenar.y);
    const dTip = Math.hypot(anchor!.x - tip.x, anchor!.y - tip.y);
    expect(dThenar).toBeLessThan(dTip);
  });

  it("sizes an on-device overlay to the real grip span", () => {
    const lm = cGrip();
    const virtual = landmarksToPhoneAnchor(lm)!;
    const onDevice = landmarksToPhoneAnchor(lm, null, { overlayMode: "onDevice" })!;
    expect(onDevice).not.toBeNull();
    expect(onDevice.scale).toBeCloseTo(deviceGripWidth(lm), 1);
    expect(Math.abs(onDevice.scale - virtual.scale)).toBeGreaterThan(0.002);
  });

  it("mirrors x for selfie preview", () => {
    const mirrored = toMirroredPreviewAnchor({
      x: 0.2,
      y: 0.5,
      rotationRad: 0.3,
      scale: 0.15,
      pitchRad: 0.1,
      rollRad: 0.2,
    });
    expect(mirrored.x).toBeCloseTo(0.8, 5);
    expect(mirrored.rotationRad).toBeCloseTo(-0.3, 5);
    expect(mirrored.pitchRad).toBeCloseTo(0.1, 5);
    expect(mirrored.rollRad).toBeCloseTo(-0.2, 5);
  });
});

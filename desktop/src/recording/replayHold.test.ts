import { describe, expect, it } from "vitest";
import { PHONE_WIDTH_PER_PALM_WIDTH } from "../tracking/handProfile";
import { isPhoneHoldPose, landmarksToPhoneAnchor } from "../tracking/phoneAnchor";
import type { HandLandmark } from "../tracking/types";
import { trackingAt } from "./motionPlayback";
import type { MotionSample } from "./takeTypes";
import clip from "./fixtures/take-ff9c6abd-clip.json";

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

function worldFromImage(landmarks: HandLandmark[]): HandLandmark[] {
  return landmarks.map((lm) => ({
    x: (lm.x - 0.48) * 0.18,
    y: (lm.y - 0.55) * 0.18,
    z: lm.z,
  }));
}

function palmWidth(landmarks: HandLandmark[]): number {
  return Math.hypot(landmarks[5].x - landmarks[17].x, landmarks[5].y - landmarks[17].y);
}

describe("replay hold from saved take", () => {
  it("replays archived C-grip frames at 6.1″ palm scale and still rejects waves", () => {
    const samples = clip.samples as MotionSample[];
    expect(samples.length).toBeGreaterThan(3);

    const mid = trackingAt(samples, samples[Math.floor(samples.length / 2)].timeMs);
    expect(mid).not.toBeNull();
    expect(mid!.worldLandmarks ?? null).toBeNull();

    let sawHand = false;
    let holdFrames = 0;
    let waveFrames = 0;
    for (const sample of samples) {
      if (!sample.landmarks) continue;
      sawHand = true;
      if (isPhoneHoldPose(sample.landmarks)) {
        holdFrames += 1;
        const resolved = landmarksToPhoneAnchor(sample.landmarks, null, {
          worldLandmarks: sample.worldLandmarks,
          handedness: sample.handedness,
        });
        expect(resolved).not.toBeNull();
        const width = palmWidth(sample.landmarks);
        expect(resolved!.scale).toBeGreaterThan(width * PHONE_WIDTH_PER_PALM_WIDTH * 0.85);
        expect(resolved!.scale).toBeLessThan(width * PHONE_WIDTH_PER_PALM_WIDTH * 1.15);
      } else {
        waveFrames += 1;
        expect(landmarksToPhoneAnchor(sample.landmarks)).toBeNull();
      }
    }
    expect(sawHand).toBe(true);
    expect(holdFrames).toBeGreaterThan(0);
    expect(waveFrames).toBeGreaterThan(0);
  });

  it("keeps the phone at palm scale on a 16:9 frame however the knuckles tilt", () => {
    const aspect = 16 / 9;
    for (const degrees of [-60, -30, 0, 30, 60, 90]) {
      const a = (degrees * Math.PI) / 180;
      const turned = cGrip().map((p) => ({
        x: 0.5 + (p.x - 0.5) * Math.cos(a) - (p.y - 0.55) * Math.sin(a),
        y: 0.3 + (p.x - 0.5) * Math.sin(a) + (p.y - 0.55) * Math.cos(a),
        z: p.z,
      }));
      // MediaPipe divides y by the frame height, so the same hand arrives stretched.
      const framed = turned.map((p) => ({ ...p, y: p.y * aspect }));
      const anchor = landmarksToPhoneAnchor(framed, null, { aspect });
      expect(anchor).not.toBeNull();
      const ratio = anchor!.scale / palmWidth(turned);
      expect(ratio).toBeGreaterThan(PHONE_WIDTH_PER_PALM_WIDTH * 0.85);
      expect(ratio).toBeLessThan(PHONE_WIDTH_PER_PALM_WIDTH * 1.15);
    }
  });

  it("places a 6.1″ body from a C-grip plus world landmarks", () => {
    const image = cGrip();
    const world = worldFromImage(image);
    expect(isPhoneHoldPose(openPalm())).toBe(false);
    expect(isPhoneHoldPose(image)).toBe(true);
    const anchor = landmarksToPhoneAnchor(image, null, {
      worldLandmarks: world,
      handedness: "Right",
    });
    expect(anchor).not.toBeNull();
    expect(anchor!.scale).toBeCloseTo(palmWidth(image) * PHONE_WIDTH_PER_PALM_WIDTH, 3);
    expect(anchor!.scale).toBeGreaterThan(0.03);
    expect(anchor!.scale).toBeLessThan(0.22);
  });
});

import { describe, expect, it } from "vitest";
import { palmBasisFromLandmarks, thenarWebOrigin, thumbBezelSign } from "./palmBasis";
import type { HandLandmark } from "./types";

function lm(x: number, y: number, z = 0): HandLandmark {
  return { x, y, z };
}

/** Right hand, palm to camera, fingers toward -Y, thumb on the left (−X). */
function rightHand(): HandLandmark[] {
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => lm(0, 0, 0));
  pts[0] = lm(0.0, 0.08, 0);
  pts[1] = lm(-0.028, 0.03, 0);
  pts[2] = lm(-0.038, 0.01, 0);
  pts[3] = lm(-0.046, -0.01, 0);
  pts[4] = lm(-0.052, -0.02, 0);
  pts[5] = lm(-0.02, -0.012, 0);
  pts[6] = lm(-0.022, -0.032, 0);
  pts[7] = lm(-0.023, -0.048, 0);
  pts[8] = lm(-0.024, -0.06, 0);
  pts[9] = lm(0.0, -0.014, 0);
  pts[10] = lm(0.0, -0.036, 0);
  pts[11] = lm(0.0, -0.052, 0);
  pts[12] = lm(0.0, -0.066, 0);
  pts[13] = lm(0.016, -0.01, 0);
  pts[14] = lm(0.018, -0.03, 0);
  pts[15] = lm(0.019, -0.046, 0);
  pts[16] = lm(0.02, -0.058, 0);
  pts[17] = lm(0.03, 0.0, 0);
  pts[18] = lm(0.032, -0.018, 0);
  pts[19] = lm(0.033, -0.032, 0);
  pts[20] = lm(0.034, -0.042, 0);
  return pts;
}

function flipX(landmarks: HandLandmark[]): HandLandmark[] {
  return landmarks.map((p) => ({ ...p, x: -p.x }));
}

describe("palm basis", () => {
  it("is orthonormal and faces the camera", () => {
    const basis = palmBasisFromLandmarks(rightHand(), "Right");
    expect(basis).not.toBeNull();
    const { longAxis: l, widthAxis: w, normal: n } = basis!;
    expect(Math.hypot(l.x, l.y, l.z)).toBeCloseTo(1, 5);
    expect(Math.hypot(w.x, w.y, w.z)).toBeCloseTo(1, 5);
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5);
    expect(l.x * w.x + l.y * w.y + l.z * w.z).toBeCloseTo(0, 5);
    expect(l.x * n.x + l.y * n.y + l.z * n.z).toBeCloseTo(0, 5);
    expect(w.x * n.x + w.y * n.y + w.z * n.z).toBeCloseTo(0, 5);
    expect(n.z).toBeLessThan(0);
    expect(l.y).toBeLessThan(0);
  });

  it("puts the origin on the thenar web (thumb CMC ↔ index MCP)", () => {
    const hand = rightHand();
    const origin = thenarWebOrigin(hand);
    expect(origin.x).toBeCloseTo((hand[1].x + hand[5].x) / 2, 8);
    expect(origin.y).toBeCloseTo((hand[1].y + hand[5].y) / 2, 8);
    const basis = palmBasisFromLandmarks(hand, "Right");
    expect(basis!.origin.x).toBeCloseTo(origin.x, 8);
    expect(basis!.origin.y).toBeCloseTo(origin.y, 8);
  });

  it("flips the thumb bezel for left vs right", () => {
    const right = rightHand();
    const left = flipX(right);
    expect(thumbBezelSign(right, "Right")).toBe(-1);
    expect(thumbBezelSign(left, "Left")).toBe(1);
    expect(palmBasisFromLandmarks(right, "Right")!.thumbSign).toBe(-1);
    expect(palmBasisFromLandmarks(left, "Left")!.thumbSign).toBe(1);
  });
});

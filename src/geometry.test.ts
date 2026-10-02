import assert from "node:assert/strict";
import test from "node:test";
import { coverPoint, pickChamber, readPose, silhouetteAnchors } from "./geometry.ts";
import type { ChamberId } from "./types.ts";

test("cover mapping letterboxes a wide frame", () => {
  const point = coverPoint(0.5, 0.5, 1920, 1080, 400, 400);
  assert.equal(point.y, 200);
  assert.ok(Math.abs(point.x - 200) < 0.01);
});

test("chamber pick sticks until the hand is clearly closer", () => {
  const anchors = silhouetteAnchors(400, 800);
  const previous: ChamberId = "state";
  const nearState = { x: anchors.state.x + 10, y: anchors.state.y };
  assert.equal(pickChamber(nearState, anchors, previous), "state");
  assert.equal(pickChamber(anchors.store, anchors, previous), "store");
});

test("pose reading mirrors the camera so the right hand is ingress", () => {
  const marks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.1,
  }));
  marks[11] = { x: 0.4, y: 0.3, z: 0, visibility: 0.9 };
  marks[12] = { x: 0.6, y: 0.3, z: 0, visibility: 0.9 };
  marks[23] = { x: 0.42, y: 0.7, z: 0, visibility: 0.9 };
  marks[24] = { x: 0.58, y: 0.7, z: 0, visibility: 0.9 };
  marks[16] = { x: 0.18, y: 0.5, z: -0.4, visibility: 0.9 };
  const reading = readPose(marks, 640, 480, 640, 480);
  assert.ok(reading);
  assert.ok(reading.wrist.x > 320);
  assert.equal(reading.pressing, true);
  assert.ok(reading.anchors.ingress.x > reading.anchors.egress.x);
});

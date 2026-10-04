import { describe, expect, it } from "vitest";
import { getPreset, listPresets } from "./presets";

describe("product presets", () => {
  it("exposes Reviewer, App demo, and Social clip", () => {
    const ids = listPresets().map((p) => p.id);
    expect(ids).toEqual(["reviewer", "app_demo", "social_clip"]);
  });

  it("social clip is vertical 9:16", () => {
    const social = getPreset("social_clip");
    expect(social.width / social.height).toBeCloseTo(9 / 16, 5);
  });
});

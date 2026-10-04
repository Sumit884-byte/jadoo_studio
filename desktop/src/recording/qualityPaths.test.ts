import { describe, expect, it } from "vitest";
import { captureStamp, sanitizeCapturePath } from "./qualityPaths";

describe("quality paths", () => {
  it("allows selfie and take files", () => {
    expect(sanitizeCapturePath("selfies/hands-up.jpg")).toBe("selfies/hands-up.jpg");
    expect(sanitizeCapturePath("takes/clip.webm")).toBe("takes/clip.webm");
    expect(sanitizeCapturePath("catalog.json")).toBe("catalog.json");
  });

  it("rejects path escape", () => {
    expect(() => sanitizeCapturePath("../secret.jpg")).toThrow();
    expect(() => sanitizeCapturePath("selfies/../../x")).toThrow();
  });

  it("builds a filesystem-safe stamp", () => {
    expect(captureStamp(new Date("2026-10-03T10:11:12.123Z"), "abc-def")).toBe(
      "2026-10-03T10-11-12-123-abc-def",
    );
  });
});

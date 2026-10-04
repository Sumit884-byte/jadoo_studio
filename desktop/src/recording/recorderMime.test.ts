import { describe, expect, it } from "vitest";
import { pickRecorderMime, takeExtension } from "./recorderMime";

describe("recorder mime", () => {
  it("picks the first supported type", () => {
    expect(pickRecorderMime((mime) => mime === "video/webm")).toBe("video/webm");
  });

  it("returns empty when nothing is supported", () => {
    expect(pickRecorderMime(() => false)).toBe("");
  });

  it("maps mime to a filename extension", () => {
    expect(takeExtension("video/mp4")).toBe("mp4");
    expect(takeExtension("video/webm;codecs=vp9")).toBe("webm");
  });
});

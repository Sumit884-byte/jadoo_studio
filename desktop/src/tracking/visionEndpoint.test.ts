import { describe, expect, it } from "vitest";
import { isRemoteVisionUrl, parseVisionEndpoint, resolveVisionBase } from "./visionEndpoint";

describe("vision endpoint", () => {
  it("uses the local proxy when unset", () => {
    expect(resolveVisionBase("")).toBe("/__conjure/vision");
    expect(isRemoteVisionUrl("")).toBe(false);
  });

  it("flags a Render host as remote", () => {
    expect(parseVisionEndpoint(" https://jadoo-vision.onrender.com/ ")).toBe(
      "https://jadoo-vision.onrender.com/",
    );
    expect(isRemoteVisionUrl("https://jadoo-vision.onrender.com")).toBe(true);
    expect(isRemoteVisionUrl("http://127.0.0.1:8787")).toBe(false);
  });
});

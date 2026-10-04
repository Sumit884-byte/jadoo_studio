import { describe, expect, it } from "vitest";
import { userError, userErrorFromUnknown } from "./errors";

describe("user-facing errors", () => {
  it("maps hand_not_visible copy", () => {
    const err = userError("hand_not_visible");
    expect(err.title).toBe("Hand not visible");
    expect(err.recovery).toMatch(/lighting/i);
  });

  it("maps DOMException NotReadableError to camera in use", () => {
    const dom = new DOMException("Device in use", "NotReadableError");
    expect(userErrorFromUnknown(dom).code).toBe("camera_in_use");
  });
});

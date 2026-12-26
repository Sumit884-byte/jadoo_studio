import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSettings, saveSettings } from "./settings";

function stubStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  });
}

describe("settings saved before the rename to Conjure", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are kept, then superseded by the first save", () => {
    stubStorage({
      "jadoo.studio.settings.v1": JSON.stringify({ onboardingComplete: true, presetId: "app_demo" }),
    });
    const old = loadSettings();
    expect(old.onboardingComplete).toBe(true);
    expect(old.presetId).toBe("app_demo");
    saveSettings({ ...old, presetId: "reviewer" });
    expect(loadSettings().presetId).toBe("reviewer");
  });
});

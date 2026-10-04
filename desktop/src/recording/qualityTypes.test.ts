import { describe, expect, it } from "vitest";
import { emptyCatalog, upsertCatalogItem } from "./qualityTypes";

describe("quality catalog", () => {
  it("upserts by id and keeps the newest first", () => {
    const first = upsertCatalogItem(emptyCatalog(), {
      id: "a",
      kind: "selfie",
      createdAt: "2026-01-01T00:00:00.000Z",
      label: "one",
      files: {},
    });
    const next = upsertCatalogItem(first, {
      id: "b",
      kind: "take",
      createdAt: "2026-01-02T00:00:00.000Z",
      label: "two",
      files: {},
    });
    expect(next.items.map((item) => item.id)).toEqual(["b", "a"]);
    const updated = upsertCatalogItem(next, {
      id: "a",
      kind: "selfie",
      createdAt: "2026-01-03T00:00:00.000Z",
      label: "one-updated",
      files: { image: "selfies/a.jpg" },
    });
    expect(updated.items).toHaveLength(2);
    expect(updated.items[0]?.id).toBe("a");
    expect(updated.items[0]?.label).toBe("one-updated");
  });
});

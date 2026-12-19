import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetchPage = vi.fn();
vi.mock("@/lib/api/client", () => ({
  apiFetch: vi.fn(),
  apiFetchPage: (...args: unknown[]) => apiFetchPage(...args),
  apiUpload: vi.fn(),
}));

import { inventoryApi } from "./api";
import { buildFormulationParams, FORMULATION_PAGE_SIZE } from "./formulation-query";

describe("inventoryApi.listFormulationFeedItems", () => {
  beforeEach(() => apiFetchPage.mockReset());

  it("sends search, class, cursor and the page size to the formulation route", async () => {
    apiFetchPage.mockResolvedValue({ items: [], meta: { hasNextPage: false } });
    await inventoryApi.listFormulationFeedItems(buildFormulationParams(" mix ", "CONCENTRATE"), "cur-1");
    expect(apiFetchPage).toHaveBeenCalledWith("/inventory/feed-items/formulation", {
      searchParams: { search: "mix", feedClass: "CONCENTRATE", cursor: "cur-1", limit: FORMULATION_PAGE_SIZE },
    });
  });

  it("reaches a concentrate beyond the first page via search (first page is forage only)", async () => {
    const forage = Array.from({ length: FORMULATION_PAGE_SIZE }, (_, n) => ({ id: `f${n}`, feedClass: "FORAGE" }));
    const lateMix = { id: "late", name: "ZZ-TEST mix", feedClass: "CONCENTRATE" };
    apiFetchPage.mockImplementation((...args: unknown[]) => {
      const init = args[1] as { searchParams: { search?: string } } | undefined;
      return Promise.resolve(
        init?.searchParams.search
          ? { items: [lateMix], meta: { hasNextPage: false } }
          : { items: forage, meta: { hasNextPage: true, endCursor: "next" } },
      );
    });
    const first = await inventoryApi.listFormulationFeedItems(buildFormulationParams(""));
    expect(first.items.some((i) => i.id === "late")).toBe(false);
    expect(first.meta.hasNextPage).toBe(true);
    const found = await inventoryApi.listFormulationFeedItems(buildFormulationParams("zz-test"));
    expect(found.items.map((i) => i.id)).toEqual(["late"]);
  });
});

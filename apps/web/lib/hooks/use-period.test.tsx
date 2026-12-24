import { act, renderHook } from "@testing-library/react";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { usePeriod } from "./use-period";

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));

// The bug only shows east of UTC: a local midnight is the previous day in UTC.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Dhaka";
});
afterAll(() => {
  process.env.TZ = originalTz;
});

describe("usePeriod custom range (TZ=Asia/Dhaka)", () => {
  it("reads the URL days as local days, the last one included", () => {
    const { result } = renderHook(() => usePeriod(), {
      wrapper: withNuqsTestingAdapter({ searchParams: "?preset=custom&from=2026-12-01&to=2026-12-10" }),
    });
    expect(result.current.from.toISOString()).toBe("2026-11-30T18:00:00.000Z");
    expect(result.current.to.toISOString()).toBe("2026-12-10T17:59:59.999Z");
  });

  it("writes the picked local days to the URL without shifting them", async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => usePeriod(), { wrapper: withNuqsTestingAdapter({ onUrlUpdate }) });
    await act(async () => result.current.setRange(new Date(2026, 11, 1), new Date(2026, 11, 10)));
    await vi.waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
    const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams as URLSearchParams;
    expect(params.get("from")).toBe("2026-12-01");
    expect(params.get("to")).toBe("2026-12-10");
  });
});

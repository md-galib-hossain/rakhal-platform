import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/lib/api/errors";
import type { ApiErrorCode } from "@/types/api";
import { useIdempotencyKey } from "./use-idempotency-key";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (message: string) => toastError(message) } }));
vi.mock("next-intl", () => ({ useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}` }));

const apiError = (code: string, status: number) => new ApiError(code as ApiErrorCode, `server: ${code}`, status);

function fail(err: unknown) {
  const close = vi.fn();
  const { result } = renderHook(() => useIdempotencyKey());
  const before = result.current.current();
  act(() => result.current.handleFailure(err, { genericError: "generic", close }));
  return { result, before, close };
}

describe("useIdempotencyKey", () => {
  beforeEach(() => toastError.mockClear());

  it.each([
    ["a lost response", new NetworkError("offline"), "generic"],
    ["a server error", apiError("INTERNAL_ERROR", 502), "server: INTERNAL_ERROR"],
    ["a request still in progress", apiError("IDEMPOTENCY_IN_PROGRESS", 409), "server: IDEMPOTENCY_IN_PROGRESS"],
  ])("keeps the key after %s", (_name, err, message) => {
    const { result, before, close } = fail(err);
    expect(result.current.current()).toBe(before);
    expect(close).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(message);
  });

  it("says the earlier attempt may be recorded and closes when the key was reused", () => {
    const { close } = fail(apiError("IDEMPOTENCY_KEY_REUSED", 422));
    expect(close).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith("common.earlierAttemptMayBeRecorded");
  });

  it("takes a fresh key after a rejection that wrote nothing", () => {
    const { result, before, close } = fail(apiError("VALIDATION_ERROR", 400));
    expect(result.current.current()).not.toBe(before);
    expect(close).not.toHaveBeenCalled();
  });

  it("keeps the key after a later rejection once an attempt may have committed", () => {
    const { result, before } = fail(new NetworkError("offline"));
    act(() => result.current.handleFailure(apiError("RATE_LIMITED", 429), { genericError: "generic", close: vi.fn() }));
    expect(result.current.current()).toBe(before);
  });
});

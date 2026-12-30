import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useEffect } from "react";
import en from "@/i18n/messages/en.json";
import { GoogleButton } from "./google-button";

const script = vi.hoisted(() => ({ fires: true }));
vi.mock("next/script", () => ({
  default: function Script({ onReady }: { onReady: () => void }) {
    useEffect(() => {
      if (script.fires) onReady();
    }, [onReady]);
    return null;
  },
}));

const renderButton = (onCredential = vi.fn()) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
      <GoogleButton onCredential={onCredential} />
    </NextIntlClientProvider>,
  );

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.google;
  script.fires = true;
});

describe("GoogleButton", () => {
  it("renders nothing without a client id", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "");
    const { container } = renderButton();
    expect(container.innerHTML).toBe("");
  });

  it("draws the button when the script was already loaded and fires nothing", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "web-client-id");
    script.fires = false;
    const draw = vi.fn();
    window.google = { accounts: { id: { initialize: vi.fn(), renderButton: draw } } };

    renderButton();

    await waitFor(() => expect(draw).toHaveBeenCalled());
  });

  it("asks Google to draw the button and passes the ID token on", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "web-client-id");
    const initialize = vi.fn();
    const draw = vi.fn();
    window.google = { accounts: { id: { initialize, renderButton: draw } } };
    const onCredential = vi.fn();

    renderButton(onCredential);

    expect(screen.getByText("or")).toBeTruthy();
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: "web-client-id" }));
    expect(draw.mock.calls[0][1]).toMatchObject({ text: "continue_with", locale: "en" });
    initialize.mock.calls[0][0].callback({ credential: "the-id-token" });
    expect(onCredential).toHaveBeenCalledWith("the-id-token");
  });
});

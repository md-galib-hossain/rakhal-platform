"use client"; // Google Identity Services renders into the DOM from a browser script

import Script from "next/script";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

interface GoogleIdentityApi {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentityApi } };
  }
}

/**
 * "Continue with Google" (ADR-011). Google draws the button and hands back an ID token. Renders
 * nothing without `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, and nothing visible until Google's script loads.
 */
export function GoogleButton({ onCredential }: { onCredential: (idToken: string) => void }) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const t = useTranslations("auth.google");
  const locale = useLocale();
  const { resolvedTheme } = useTheme();
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // The script may already be on the page (client navigation from another form), with no new load event.
  useEffect(() => {
    if (window.google) queueMicrotask(() => setReady(true));
  }, []);
  // Google keeps the callback it was initialised with; read the latest handler through a ref.
  const handler = useRef(onCredential);
  useEffect(() => {
    handler.current = onCredential;
  });

  useEffect(() => {
    const identity = window.google?.accounts.id;
    if (!ready || !clientId || !identity || !container.current) return;
    identity.initialize({ client_id: clientId, callback: (r) => handler.current(r.credential) });
    identity.renderButton(container.current, {
      type: "standard",
      text: "continue_with",
      size: "large",
      shape: "rectangular",
      logo_alignment: "center",
      theme: resolvedTheme === "dark" ? "filled_black" : "outline",
      // Google accepts 200-400px.
      width: Math.min(Math.max(container.current.offsetWidth, 200), 400),
      locale,
    });
  }, [ready, clientId, locale, resolvedTheme]);

  if (!clientId) return null;

  return (
    <>
      <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={() => setReady(true)} />
      <div className="flex w-full flex-col gap-4">
        {ready ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t("or")}
            <span className="h-px flex-1 bg-border" />
          </div>
        ) : null}
        <div ref={container} className="flex min-h-11 w-full justify-center" />
      </div>
    </>
  );
}

// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { rejectCrossSite } from "./same-origin";

const request = (headers: Record<string, string>) =>
  // The internal URL the app sees behind Caddy, on purpose different from the public host.
  new NextRequest("http://web:3005/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
  });

describe("rejectCrossSite", () => {
  it.each<[string, Record<string, string>]>([
    ["a same-origin browser fetch", { "sec-fetch-site": "same-origin", origin: "https://farm.rakhal.app" }],
    ["Origin matching Host", { origin: "http://192.168.0.5:3005", host: "192.168.0.5:3005" }],
    ["Origin matching the forwarded host", { origin: "https://farm.rakhal.app", host: "web:3005", "x-forwarded-host": "farm.rakhal.app" }],
  ])("allows %s", (_label, headers) => {
    expect(rejectCrossSite(request(headers))).toBeNull();
  });

  it.each<[string, Record<string, string>]>([
    ["another site", { "sec-fetch-site": "cross-site", origin: "https://evil.example" }],
    ["a sibling subdomain", { "sec-fetch-site": "same-site" }],
    ["a foreign Origin without fetch metadata", { origin: "https://evil.example", host: "farm.rakhal.app" }],
    ["an opaque Origin", { origin: "null", host: "farm.rakhal.app" }],
    ["neither header", { host: "farm.rakhal.app" }],
    ["a form post", { "sec-fetch-site": "same-origin", "content-type": "text/plain" }],
  ])("rejects %s", (_label, headers) => {
    expect(rejectCrossSite(request(headers))?.status).toBe(403);
  });
});

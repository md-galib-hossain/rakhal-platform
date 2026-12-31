/**
 * Which backend paths the browser bridge (`/api/backend/*`) may forward. The admin API belongs to
 * the admin app only. The check runs on the parsed URL, so it sees the path `fetch` will request.
 */
export function isBridgeAllowed(apiBaseUrl: string, segments: string[]): boolean {
  const base = new URL(apiBaseUrl).pathname.replace(/\/+$/, "");
  const target = new URL(`${apiBaseUrl}/${segments.join("/")}`).pathname.toLowerCase();
  const prefix = base.toLowerCase();
  if (!target.startsWith(`${prefix}/`)) return false;
  const first = target.slice(prefix.length).split("/").find(Boolean);
  return first !== "admin";
}

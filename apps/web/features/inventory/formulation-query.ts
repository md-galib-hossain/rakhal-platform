import type { FeedClass } from "./types";

/** Server page size of the formulation picker list (route allows 1..500). Small enough to render fast,
 * large enough that a typical farm needs one page. */
export const FORMULATION_PAGE_SIZE = 50;

/** Route limit on `search` (`GET /inventory/feed-items/formulation`). */
export const FORMULATION_SEARCH_MAX = 120;

export interface FormulationFeedItemParams {
  search?: string;
  feedClass?: FeedClass;
}

/** Normalizes what the user typed into the route's params: trimmed, capped at the route's max length
 * (the server 400s above it), and an empty term is omitted so it never narrows the list. */
export function buildFormulationParams(search: string, feedClass?: FeedClass | null): FormulationFeedItemParams {
  const term = search.trim().slice(0, FORMULATION_SEARCH_MAX).trim();
  return { search: term === "" ? undefined : term, feedClass: feedClass ?? undefined };
}

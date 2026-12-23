"use client";

import { useEffect, useState } from "react";

/** `value`, but only after it has stopped changing for `ms` — keeps a search box from firing a request per keystroke. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

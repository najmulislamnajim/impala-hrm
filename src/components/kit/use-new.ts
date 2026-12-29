"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** Reads and writes one value in the address bar, for dialogs and open records. */
export function useParam(name: string): [string, (v: string) => void] {
  const [router, path, q] = [useRouter(), usePathname(), useSearchParams()];
  const set = useCallback((v: string) => {
    const next = new URLSearchParams(q);
    if (v) next.set(name, v);
    else next.delete(name);
    router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
  }, [router, path, q, name]);
  return [q.get(name) ?? "", set];
}
/** `?new=1` opens the page's main form. */
export function useNew(): [boolean, (open: boolean) => void] {
  const [v, set] = useParam("new");
  return [v === "1", (open) => set(open ? "1" : "")];
}

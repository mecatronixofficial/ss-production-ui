"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { qs } from "@/lib/api";

/**
 * "+ Add new" from a dropdown in a form, in the same tab: the form is kept as a draft, the page that adds the thing
 * opens (Parties, Settings → Fabric names & yarn counts) with what was typed filled in, and saving (or cancelling) there comes back
 * here, reopens the form as it was and picks what was just added.
 */

const draftKey = (form: string) => `erp:add-trip:${form}`;
/** Set by the add page when it sends the person back: the draft is restored only on that return. */
const BACK_KEY = "erp:add-trip:back";
const ADDED_KEY = "erp:add-trip:added";

type Target = "party" | "count";
const TARGETS: Record<Target, { label: string; href: (typed: string, returnTo: string) => string }> = {
  party: { label: "Add new party", href: (typed, returnTo) => `/masters/parties${qs({ new: "1", name: typed || undefined, return: returnTo })}` },
  count: { label: "Add new count", href: (typed, returnTo) => `/settings${qs({ count: typed || " ", return: returnTo })}#names` },
};

/** A return path that stays inside the app. */
export const safeReturn = (value: string | null | undefined) => (value && value.startsWith("/") && !value.startsWith("//") ? value : null);

/** On the add page: go back to the form, with the name just added (null when cancelled) for it to pick. */
export function finishAddTrip(router: { push: (href: string) => void }, returnTo: string, added: string | null) {
  sessionStorage.setItem(BACK_KEY, "1");
  if (added) sessionStorage.setItem(ADDED_KEY, added);
  else sessionStorage.removeItem(ADDED_KEY);
  router.push(returnTo);
}

/**
 * In a form: `go(target, typed, field)` saves `state` and opens the add page; when the person comes back the form
 * (reopened by the page's `?<reopen>=1`) gets `restore(state, added, field)`.
 */
export function useAddTrip<T>(form: string, reopen: string, state: T, restore: (state: T, added: string | null, field: string) => void) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const latest = useRef({ state, restore });
  latest.current = { state, restore };

  useEffect(() => {
    const raw = sessionStorage.getItem(draftKey(form));
    if (!raw || sessionStorage.getItem(BACK_KEY) !== "1") return;
    sessionStorage.removeItem(draftKey(form));
    sessionStorage.removeItem(BACK_KEY);
    const added = sessionStorage.getItem(ADDED_KEY);
    sessionStorage.removeItem(ADDED_KEY);
    try {
      const draft = JSON.parse(raw) as { state: T; field: string };
      latest.current.restore(draft.state, added, draft.field);
    } catch {
      // A broken draft is dropped: the form opens empty.
    }
  }, [form]);

  const go = (target: Target, typed: string, field: string) => {
    sessionStorage.setItem(draftKey(form), JSON.stringify({ state: latest.current.state, field }));
    sessionStorage.removeItem(BACK_KEY);
    const back = new URLSearchParams(params.toString());
    back.set(reopen, "1");
    router.push(TARGETS[target].href(typed, `${pathname}?${back.toString()}`));
  };
  /** The dropdown's `addNew` for this target and field. */
  return (target: Target, field: string) => ({ label: TARGETS[target].label, onGo: (typed: string) => go(target, typed, field) });
}

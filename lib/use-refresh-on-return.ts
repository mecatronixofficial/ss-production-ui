"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `refresh` when the person comes back to this tab (e.g. after adding a party in another tab from a dropdown's
 * "Add new"), so the lists show what they just added.
 */
export function useRefreshOnReturn(refresh: () => unknown) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") void latest.current();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);
}

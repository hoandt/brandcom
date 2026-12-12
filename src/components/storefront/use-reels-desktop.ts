"use client";

import { useSyncExternalStore } from "react";

const desktopQuery = "(min-width: 768px)";

function subscribe(callback: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getSnapshot() {
  return window.matchMedia(desktopQuery).matches;
}

export function useReelsDesktop() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

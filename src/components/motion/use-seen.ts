"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

const REDUCE = "(prefers-reduced-motion: reduce)";

function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia(REDUCE);
  const mo = new MutationObserver(cb);
  mq.addEventListener("change", cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  return () => {
    mq.removeEventListener("change", cb);
    mo.disconnect();
  };
}

const motionOn = () => !window.matchMedia(REDUCE).matches && document.documentElement.dataset.motion !== "off";

/** False on the server and with reduced motion (the system setting or `<html data-motion="off">`). */
export function useMotionOn(): boolean {
  return useSyncExternalStore(subscribeMotion, motionOn, () => false);
}

/**
 * True from the first time `threshold` of the element is on screen, and stays true. Used to start a moment that
 * explains something when the visitor can see it, not while it is still below the fold.
 */
export function useSeen(ref: RefObject<Element | null>, threshold = 0.4): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!("IntersectionObserver" in window)) {
      const t = setTimeout(() => setSeen(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold, seen]);
  return seen;
}

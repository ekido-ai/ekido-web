"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";

type Theme = "dark" | "light";

/** Reads the theme straight from <html data-theme>, which the inline head script set before paint. */
function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
const read = (): Theme => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");

export const SWAP_MS = 500;

function apply(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("ekido.theme", theme);
  } catch {
    /* storage blocked: applies for this visit only */
  }
}

/**
 * The new theme opens as a circle from the button. A browser without view transitions, or a person who asked for less
 * motion, gets the plain swap.
 */
function swap(theme: Theme, button: HTMLElement) {
  const root = document.documentElement;
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply(theme);
  const box = button.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  // The class limits the CSS in globals.css to this swap, so other view transitions keep their own animation.
  root.classList.add("theme-swap");
  const transition = document.startViewTransition(() => apply(theme));
  void transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: SWAP_MS, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {
      /* the browser skipped the animation (hidden tab): the theme is already applied */
    });
  void transition.finished.finally(() => root.classList.remove("theme-swap"));
}

/** Dark is the projector default; light is for bright rooms. Saved per browser. */
export function ThemeToggle() {
  const t = useTranslations("shell.theme");
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;
  const label = t(next === "light" ? "switchToLight" : "switchToDark");
  return (
    <button
      type="button"
      onClick={(event) => swap(next, event.currentTarget)}
      aria-label={label}
      title={label}
      className="inline-flex size-8 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

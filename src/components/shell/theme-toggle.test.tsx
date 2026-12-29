// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { ThemeToggle } from "./theme-toggle";

const theme = () => document.documentElement.getAttribute("data-theme");
const click = () => fireEvent.click(screen.getByRole("button"));

/** A browser that has view transitions. */
function withTransitions() {
  const start = vi.fn((update: () => void) => {
    update();
    return { ready: Promise.resolve(), finished: Promise.resolve() };
  });
  Object.assign(document, { startViewTransition: start });
  document.documentElement.animate = vi.fn();
  return start;
}
const reducedMotion = (on: boolean) => vi.spyOn(window, "matchMedia").mockReturnValue({ matches: on } as MediaQueryList);

beforeEach(() => document.documentElement.setAttribute("data-theme", "light"));
afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  vi.restoreAllMocks();
});

describe("ThemeToggle", () => {
  it("swaps and remembers the theme in a browser without view transitions", () => {
    renderEn(<ThemeToggle />);
    click();
    expect(theme()).toBe("dark");
    expect(localStorage.getItem("ekido.theme")).toBe("dark");
  });

  it("opens the new theme as a circle from the button", async () => {
    const start = withTransitions();
    reducedMotion(false);
    renderEn(<ThemeToggle />);
    click();
    expect(start).toHaveBeenCalledOnce();
    expect(theme()).toBe("dark");
    await vi.waitFor(() => expect(document.documentElement.animate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.documentElement.classList.contains("theme-swap")).toBe(false));
  });

  it("skips the animation for someone who asked for less motion", () => {
    const start = withTransitions();
    reducedMotion(true);
    renderEn(<ThemeToggle />);
    click();
    expect(start).not.toHaveBeenCalled();
    expect(theme()).toBe("dark");
  });
});

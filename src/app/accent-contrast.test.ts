import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const HEX_COLOR = /^#([0-9a-f]{6})$/i;

function relativeLuminance(hex: string): number {
  const match = HEX_COLOR.exec(hex.trim());
  if (!match) throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Collects cascaded --accent* custom properties for each non-at-rule selector in globals.css. */
function parseAccentThemes(css: string): Map<string, Record<string, string>> {
  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "");
  const themes = new Map<string, Record<string, string>>();
  const blockPattern = /([^{}]+)\{([^{}]+)\}/g;
  for (const match of stripped.matchAll(blockPattern)) {
    const selector = match[1].trim().replace(/\s+/g, " ");
    if (selector.startsWith("@")) continue;
    const props: Record<string, string> = {};
    for (const decl of match[2].matchAll(/(--accent(?:-[a-z]+)?)\s*:\s*([^;]+);/g)) {
      props[decl[1]] = decl[2].trim();
    }
    if (Object.keys(props).length > 0) {
      themes.set(selector, { ...themes.get(selector), ...props });
    }
  }
  return themes;
}

describe("accent ink contrast in globals.css", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  const themes = parseAccentThemes(css);
  const darkRoot = ':root[data-style="nexora"]:not([data-theme="light"])';
  const lightRoot = ':root[data-style="nexora"][data-theme="light"]';

  it("defines accent-ink for light, dark, and .theme-dark", () => {
    for (const selector of [lightRoot, darkRoot, ".theme-dark"]) {
      expect(themes.get(selector)?.["--accent-ink"], selector).toBeTruthy();
    }
  });

  it("keeps --accent-ink at least 4.5:1 against --accent and --accent-strong in every theme", () => {
    const inheritedAccent = themes.get(lightRoot)?.["--accent"];
    expect(inheritedAccent).toBeTruthy();
    expect(themes.get(darkRoot)?.["--accent"]).toBe(inheritedAccent);

    for (const [selector, tokens] of themes) {
      const ink = tokens["--accent-ink"];
      if (!ink) continue;
      const accent = tokens["--accent"] ?? inheritedAccent!;
      expect(contrastRatio(ink, accent), `${selector}: --accent-ink (${ink}) on --accent (${accent})`).toBeGreaterThanOrEqual(4.5);
      if (tokens["--accent-strong"]) {
        expect(
          contrastRatio(ink, tokens["--accent-strong"]),
          `${selector}: --accent-ink (${ink}) on --accent-strong (${tokens["--accent-strong"]})`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";

/*
 * A message key that does not exist shows the key itself on screen. This checks that every plain `t("key")` the files below
 * call exists in their namespace (a dotted namespace like "demo.account" is followed). It only follows simple string-literal
 * calls; keys built from values (`t(`demos.${role}.label`)`) are not checked.
 */
const FILES: [string, string][] = [
  ["src/components/train/train-flow.tsx", "train"],
  ["src/components/prepare/dataset-prep.tsx", "prepare"],
  ["src/components/landing/home-finder.tsx", "finder"],
  ["src/app/account/page.tsx", "demo.account"],
  ["src/components/wallet/wallet-button.tsx", "shell.wallet"],
];

function has(path: string[]): boolean {
  let node: unknown = en;
  for (const part of path) {
    if (node && typeof node === "object" && part in (node as object)) node = (node as Record<string, unknown>)[part];
    else return false;
  }
  return true;
}

describe("message keys", () => {
  for (const [file, namespace] of FILES) {
    it(`${file} only asks for keys that exist in "${namespace}"`, () => {
      const source = readFileSync(file, "utf8");
      const keys = [...source.matchAll(/\bt\("([A-Za-z0-9_.]+)"/g)].map((m) => m[1]);
      expect(keys.length).toBeGreaterThan(5);
      const missing = keys.filter((key) => !has([...namespace.split("."), ...key.split(".")]));
      expect(missing).toEqual([]);
    });
  }
  it("the files exist", () => {
    for (const [file] of FILES) expect(statSync(join(process.cwd(), file)).isFile()).toBe(true);
    expect(readdirSync("messages")).toContain("en.json");
  });
});

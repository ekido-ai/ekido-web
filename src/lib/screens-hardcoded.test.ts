import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/*
 * Guard against new hard-coded visible text creeping back into the ten "How it works" pages.
 * Uses the TypeScript parser (already installed) so comments, className values, and JSX logic
 * never trigger false alarms. Checks JSX text nodes and aria-label / title / alt / placeholder.
 */
const PAGES = [
  "src/app/dashboard/page.tsx",
  "src/app/replay/page.tsx",
  "src/app/settlement/page.tsx",
  "src/app/verify/page.tsx",
  "src/app/chain/page.tsx",
  "src/app/recovery/page.tsx",
  "src/app/quality/page.tsx",
  "src/app/earnings/page.tsx",
  "src/app/jobs/new/page.tsx",
  "src/app/account/page.tsx",
  "src/components/prepare/dataset-prep.tsx",
  "src/components/train/train-flow.tsx",
];

const VISIBLE_ATTRS = new Set(["aria-label", "title", "alt", "placeholder"]);

/** Units, formats, token symbols, prefixes and contract expressions that intentionally stay as literals. */
const ALLOWED = new Set([
  "USDC",
  "ETH",
  "CSV",
  "JSON",
  "UTC",
  "0.00 USDC",
  "0x…",
  "0",
  "USDC.balanceOf(escrow)",
  "totalLocked() + totalWithdrawable()",
]);

function findHardcoded(file: string): string[] {
  const source = readFileSync(join(process.cwd(), file), "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];

  const record = (raw: string, where: string, node: ts.Node) => {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text || ALLOWED.has(text)) return;
    if (!/[A-Za-z]{2,}/.test(text)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    found.push(`${file}:${line + 1} (${where}): ${JSON.stringify(text)}`);
  };

  function visit(node: ts.Node) {
    if (ts.isJsxText(node)) {
      record(node.getText(sf), "text", node);
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (VISIBLE_ATTRS.has(name) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          record(node.initializer.text, name, node.initializer);
        } else if (
          ts.isJsxExpression(node.initializer) &&
          node.initializer.expression &&
          (ts.isStringLiteral(node.initializer.expression) ||
            ts.isNoSubstitutionTemplateLiteral(node.initializer.expression))
        ) {
          record(node.initializer.expression.text, name, node.initializer.expression);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return found;
}

describe("no hard-coded visible text on guarded screens", () => {
  for (const file of PAGES) {
    it(`${file} has no hard-coded JSX text or visible attributes`, () => {
      expect(findHardcoded(file)).toEqual([]);
    });
  }
});

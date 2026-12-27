import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const STATIC_FROM_RE =
  /^\s*(?:import|export)\s+(?!type\b)([\s\S]*?)\s+from\s+["']([^"']+)["']/gm;
const SIDE_EFFECT_IMPORT_RE = /^\s*import\s+["']([^"']+)["']/gm;

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function isTypeOnlyClause(clause: string): boolean {
  const match = clause.match(/^\{([\s\S]*)\}$/);
  if (!match) return false;
  const parts = match[1]
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^type\s+/.test(p));
}

function runtimeSpecifiers(file: string): string[] {
  const code = stripComments(readFileSync(file, "utf8"));
  const specs: string[] = [];
  for (const m of code.matchAll(STATIC_FROM_RE)) {
    if (!isTypeOnlyClause(m[1].trim())) specs.push(m[2]);
  }
  for (const m of code.matchAll(SIDE_EFFECT_IMPORT_RE)) {
    specs.push(m[1]);
  }
  return specs;
}

function resolveLocal(fromFile: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith("@/")) base = resolve(srcDir, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
  if (!base) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(candidate) && /\.(ts|tsx)$/.test(candidate)) return candidate;
  }
  return null;
}

function collectEdges(entry: string): { from: string; spec: string; target: string | null }[] {
  const seen = new Set<string>();
  const edges: { from: string; spec: string; target: string | null }[] = [];
  const stack = [resolve(srcDir, entry)];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of runtimeSpecifiers(file)) {
      const target = resolveLocal(file, spec);
      edges.push({
        from: relative(srcDir, file).replace(/\\/g, "/"),
        spec,
        target: target ? relative(srcDir, target).replace(/\\/g, "/") : null,
      });
      if (target && !seen.has(target)) stack.push(target);
    }
  }
  return edges;
}

function forbiddenViolations(entry: string, forbiddenSpec: RegExp, forbiddenTarget: RegExp): string[] {
  return collectEdges(entry)
    .filter(({ spec, target }) => forbiddenSpec.test(spec) || (target !== null && forbiddenTarget.test(target)))
    .map(({ from, spec, target }) => `${from} -> ${target ?? spec}`);
}

describe("shell bundle boundary (ticket #159)", () => {
  it("keeps app-shell free of static runtime imports of viem, chain, and wallet modules", () => {
    expect(
      forbiddenViolations(
        "components/shell/app-shell.tsx",
        /^viem(\/.*)?$/,
        /^(components\/(chain|wallet)\/|lib\/chain\/|lib\/wallet\/(escrow|session)\.ts$)/,
      ),
    ).toEqual([]);
  });

  it("keeps wallet-button free of static runtime imports of viem and chain/escrow/session modules", () => {
    expect(
      forbiddenViolations(
        "components/wallet/wallet-button.tsx",
        /^viem(\/.*)?$/,
        /^(lib\/chain\/|lib\/wallet\/(escrow|session)\.ts$)/,
      ),
    ).toEqual([]);
  });
});

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import sample from "../../../replay/recordings/sample-demo.json";
import { providerNotes, recoveries, recoveryFeed } from "./derive";
import { localizeMomentText, momentLabel, momentsOf, momentText } from "./moments";
import { reduceAll } from "./reduce";
import type { Recording } from "./types";
import { compileAttempts, configChanges, localizeQualitySentence, qualityRows, qualitySentence } from "./views";

/* The screens build message keys while they run, so a missing key would only show up as raw text on the page.
 * Replaying the recorded run through every key catches that, and keeps the English equal to what the code says. */
type T = (key: string, values?: Record<string, string | number>) => string;
const say = (namespace: string) =>
  createTranslator({ locale: "en", messages: en, namespace: namespace as never, onError: (e) => { throw e; } }) as unknown as T;

const events = (sample as Recording).events;
const states = events.map((_, i) => reduceAll(events.slice(0, i + 1)));
const end = states.at(-1)!;

describe("text built from the recorded run", () => {
  it("recovery steps, phases and headlines", () => {
    const t = say("demo.timeline");
    let seen = 0;
    for (const s of states) {
      for (const e of recoveryFeed(s)) { expect(t(`feed.${e.key}`, e.values)).toBe(e.title); seen++; }
      for (const r of recoveries(s)) {
        expect(t(`headline.${r.headlineKey}`, { who: r.headlineWho })).toBe(r.headline);
        for (const p of r.phases) expect(t(`phases.${p.key}`)).toBe(p.label);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("notes on each provider", () => {
    const t = say("demo.providers");
    let seen = 0;
    for (const s of states) for (const id of Object.keys(s.providers)) for (const n of providerNotes(s, id)) { expect(t(`notes.${n.key}`, n.values)).toBe(n.text); seen++; }
    expect(seen).toBeGreaterThan(0);
  });

  it("quality verdicts and changed settings", () => {
    const rows = qualityRows(end);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(localizeQualitySentence(r, say("demo.quality"))).toBe(qualitySentence(r));
    const tr = say("demo.recovery");
    for (const a of compileAttempts(end)) for (const row of a.rows) for (const c of configChanges(row.from, row.to)) expect(tr(`configField.${c.key}`)).toBe(c.field);
  });

  it("key moments", () => {
    const t = say("demo.moments");
    const moments = momentsOf(events);
    expect(moments.length).toBeGreaterThan(0);
    for (const m of moments) {
      expect(t(`label.${m.kind}`)).toBe(momentLabel[m.kind]);
      expect(localizeMomentText(m, end, t)).toEqual(momentText(m, end));
    }
  });
});

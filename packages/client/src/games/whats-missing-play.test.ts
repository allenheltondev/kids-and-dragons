import { describe, expect, it } from "vitest";
import { createWhatsMissingRound } from "./whats-missing-scene";
import * as P from "./whats-missing-play";

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `n${i}`, art: `/${i}.png`, spot: `s${i}` }));
const roundOf = (opts: Parameters<typeof createWhatsMissingRound>[1], n = 6) => {
  const r = createWhatsMissingRound(mk(n), { random: () => 0, ...opts });
  if (!r.ok) throw new Error("refused");
  return r.round;
};
const start = (round: any, o?: any) => { const r = P.startWhatsMissing(round, o); if (!r.ok) throw new Error("bad"); return r.state; };
const finding = (s: P.State) => P.finishWhatsMissingTransition(P.readyWhatsMissing(s));

describe("whats-missing-play", () => {
  it("refuses invalid rounds", () => {
    const r = roundOf({});
    expect(P.startWhatsMissing({ ...r, changes: [] })).toEqual({ ok: false, reason: "invalid-round" });
    expect(P.startWhatsMissing({ ...r, answers: [] }).ok).toBe(false);
    expect(P.startWhatsMissing({ ...r, answers: ["p0", "p0"] }).ok).toBe(false);
    expect(P.startWhatsMissing({ ...r, answers: ["zzz"] }).ok).toBe(false);
  });
  it("removal: pictured choices from before, goal hides answer, camp unchanged", () => {
    const r = roundOf({}); const snap = JSON.stringify(r);
    let s = start(r);
    expect(s.phase).toBe("study"); expect(s.transition).toBe("cloud");
    expect(s.goal).not.toContain(r.answers[0]!);
    expect(P.whatsMissingScene(s)).toEqual(r.before);
    expect(P.whatsMissingChoices(s)).toEqual(r.before);
    s = finding(s);
    expect(P.whatsMissingScene(s)).toEqual(r.after);
    s = P.guessWhatsMissing(s, r.answers[0]!);
    expect(s.phase).toBe("revealed");
    expect(P.whatsMissingScene(s)).toEqual(r.before);
    expect(JSON.stringify(r)).toBe(snap);
  });
  it("moved and swapped: tap changed objects, choices from after", () => {
    for (const changeKind of ["moved", "swapped"] as const) {
      const r = roundOf({ difficulty: "harder", changeKind, emptySpots: ["e1"] });
      let s = finding(start(r));
      expect(s.goal.toLowerCase()).toContain("tap");
      expect(P.whatsMissingChoices(s)).toEqual(r.after);
      for (const a of r.answers) s = P.guessWhatsMissing(s, a);
      expect(s.phase).toBe("revealed");
    }
  });
  it("friendly retries, repeated taps inert, partial credit, peek keeps found", () => {
    const r = roundOf({ difficulty: "harder" });
    let s = finding(start(r));
    s = P.guessWhatsMissing(s, "nope"); s = P.guessWhatsMissing(s, "nope");
    expect(s.wrong).toEqual(["nope"]); expect(s.phase).toBe("finding");
    s = P.guessWhatsMissing(s, r.answers[0]!); s = P.guessWhatsMissing(s, r.answers[0]!);
    expect(P.whatsMissingProgress(s)).toEqual({ found: 1, total: 2, complete: false });
    s = P.peekWhatsMissing(s);
    expect(s.phase).toBe("study"); expect(s.peeks).toBe(1);
    expect(P.guessWhatsMissing(s, r.answers[1]!)).toBe(s);
    s = finding(s);
    expect(s.found).toEqual([r.answers[0]]);
    s = P.guessWhatsMissing(s, r.answers[1]!);
    expect(P.whatsMissingProgress(s).complete).toBe(true);
    expect(s.phase).toBe("revealed");
  });
  it("reduced motion uses simple transition; reveal works from finding", () => {
    const s = start(roundOf({}), { reducedMotion: true });
    expect(s.transition).toBe("simple");
    expect(P.revealWhatsMissing(finding(s)).phase).toBe("revealed");
    expect(P.revealWhatsMissing(s).phase).toBe("study");
  });
  it("exit during transition is final", () => {
    let s = P.exitWhatsMissing(P.readyWhatsMissing(start(roundOf({}))));
    expect(s.phase).toBe("exited");
    for (const n of [P.finishWhatsMissingTransition(s), P.readyWhatsMissing(s), P.peekWhatsMissing(s),
      P.revealWhatsMissing(s), P.guessWhatsMissing(s, "p0")]) expect(n.phase).toBe("exited");
  });
});

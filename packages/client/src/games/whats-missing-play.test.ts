import { describe, expect, it } from "vitest";
import { createWhatsMissingRound } from "./whats-missing-scene";
import * as P from "./whats-missing-play";

const pieces = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, name: id, art: `/${id}.png`, spot: `s${i}` }));
const make = (kind: "removed" | "moved" | "swapped", opts: { reducedMotion?: boolean } = {}) => {
  const r = createWhatsMissingRound(pieces, { difficulty: "harder", changeKind: kind, emptySpots: ["x"], random: () => 0 });
  if (!r.ok) throw new Error("refused");
  const s = P.startWhatsMissing(r.round, opts);
  if (!s.ok) throw new Error("invalid");
  return { round: r.round, state: s.state };
};
const finding = (s: P.WhatsMissingState) => P.finishWhatsMissingTransition(P.readyWhatsMissing(s));

describe("whats-missing-play", () => {
  it("refuses invalid rounds", () => {
    const { round } = make("removed");
    for (const bad of [
      { ...round, changes: [] }, { ...round, answers: [] },
      { ...round, answers: ["a", "a"] }, { ...round, answers: ["zzz"] },
    ]) expect(P.startWhatsMissing(bad)).toEqual({ ok: false, reason: "invalid-round" });
  });
  it("sets goal before study without naming answers; picks transition", () => {
    for (const k of ["removed", "moved", "swapped"] as const) {
      const { round, state } = make(k);
      expect(state.phase).toBe("study");
      expect(state.goal).not.toBe("");
      for (const a of round.answers) expect(state.goal).not.toContain(a === "a" ? "zzzz" : a + ".");
      expect(state.transition).toBe("cloud");
    }
    expect(make("removed").state.goal).toMatch(/missing/);
    expect(make("moved").state.goal).toMatch(/tap what changed/i);
    expect(make("removed", { reducedMotion: true }).state.transition).toBe("simple");
  });
  it("removal: choices are before, scene before in study, after while finding", () => {
    const { round, state } = make("removed");
    expect(P.whatsMissingChoices(state)).toHaveLength(round.before.length);
    expect(P.whatsMissingScene(state)).toHaveLength(round.before.length);
    expect(P.whatsMissingScene(finding(state))).toHaveLength(round.after.length);
  });
  it("move and swap: choices are after; guesses tap changed objects", () => {
    for (const k of ["moved", "swapped"] as const) {
      const { round, state } = make(k);
      expect(P.whatsMissingChoices(state).map((p) => p.spot)).toEqual(round.after.map((p) => p.spot));
      let s = finding(state);
      for (const a of round.answers) s = P.guessWhatsMissing(s, a);
      expect(s.phase).toBe("revealed");
      expect(P.whatsMissingProgress(s)).toEqual({ found: round.answers.length, total: round.answers.length, complete: true });
    }
  });
  it("guesses count only in finding; wrong recorded once; repeats inert", () => {
    const { round, state } = make("removed");
    expect(P.guessWhatsMissing(state, "f").guesses).toEqual([]);
    const t = P.readyWhatsMissing(state);
    expect(t.phase).toBe("transition");
    expect(P.guessWhatsMissing(t, round.answers[0]!)).toBe(t);
    let s = P.finishWhatsMissingTransition(t);
    const wrong = round.before.find((p) => !round.answers.includes(p.id))!.id;
    s = P.guessWhatsMissing(P.guessWhatsMissing(s, wrong), wrong);
    expect(s.guesses).toEqual([wrong]);
    expect(s.phase).toBe("finding");
    expect(P.guessWhatsMissing(s, "nope")).toBe(s);
  });
  it("partial credit, peek keeps found, ready resumes", () => {
    const { round, state } = make("removed");
    expect(round.answers.length).toBe(2);
    let s = P.guessWhatsMissing(finding(state), round.answers[0]!);
    expect(P.whatsMissingProgress(s)).toEqual({ found: 1, total: 2, complete: false });
    s = P.peekWhatsMissing(s);
    expect(s.phase).toBe("study"); expect(s.peeks).toBe(1); expect(s.found).toHaveLength(1);
    expect(P.whatsMissingScene(s)).toHaveLength(round.before.length);
    s = finding(s);
    expect(s.phase).toBe("finding");
    s = P.guessWhatsMissing(P.guessWhatsMissing(s, round.answers[0]!), round.answers[1]!);
    expect(s.phase).toBe("revealed");
    expect(P.whatsMissingScene(s)).toHaveLength(round.before.length);
    expect(P.peekWhatsMissing(s)).toBe(s);
  });
  it("manual reveal from finding or transition", () => {
    const { state } = make("removed");
    expect(P.revealWhatsMissing(P.readyWhatsMissing(state)).phase).toBe("revealed");
    expect(P.revealWhatsMissing(finding(state)).phase).toBe("revealed");
    expect(P.revealWhatsMissing(state).phase).toBe("study");
  });
  it("exit during transition is final", () => {
    const { round, state } = make("removed");
    const x = P.exitWhatsMissing(P.readyWhatsMissing(state));
    expect(x.phase).toBe("exited");
    for (const n of [P.finishWhatsMissingTransition(x), P.readyWhatsMissing(x), P.peekWhatsMissing(x),
      P.revealWhatsMissing(x), P.guessWhatsMissing(x, round.answers[0]!), P.exitWhatsMissing(x)])
      expect(n.phase).toBe("exited");
  });
  it("never mutates the round or the source camp (resize/rerender safe)", () => {
    const src = JSON.stringify(pieces);
    const r = createWhatsMissingRound(pieces, { random: () => 0 });
    if (!r.ok) throw new Error();
    const before = JSON.stringify(r.round);
    const s = P.startWhatsMissing(r.round);
    if (!s.ok) throw new Error();
    let st = finding(s.state);
    P.whatsMissingScene(st).forEach((p) => { p.spot = "hacked"; });
    st = P.guessWhatsMissing(st, r.round.answers[0]!);
    expect(JSON.stringify(r.round)).toBe(before);
    expect(JSON.stringify(pieces)).toBe(src);
    expect(P.whatsMissingScene(st).every((p) => p.spot !== "hacked")).toBe(true);
  });
});

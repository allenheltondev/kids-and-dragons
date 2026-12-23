import { describe, expect, it } from "vitest";
import { createWhatsMissingRound } from "./whats-missing-scene";
import {
  startWhatsMissing, readyWhatsMissing, finishWhatsMissingTransition, peekWhatsMissing,
  exitWhatsMissing, guessWhatsMissing, revealWhatsMissing, whatsMissingProgress,
  whatsMissingScene, whatsMissingChoices,
} from "./whats-missing-play";

const P = (id: string) => ({ id, name: id, art: `/${id}.png`, spot: `s${id}` });
const before = ["a", "b", "c", "d"].map(P);
const removed = { before, after: before.filter((p) => p.id !== "a" && p.id !== "b"),
  changes: [{ kind: "removed" as const, pieceIds: ["a"], answerIds: ["a"] },
    { kind: "removed" as const, pieceIds: ["b"], answerIds: ["b"] }], answers: ["a", "b"] };
const moved = { before, after: before.map((p) => (p.id === "c" ? { ...p, spot: "x" } : p)),
  changes: [{ kind: "moved" as const, pieceIds: ["c"], answerIds: ["c"] }], answers: ["c"] };
const swapped = { before, after: [P("a"), P("b"), { ...P("c"), spot: "sd" }, { ...P("d"), spot: "sc" }],
  changes: [{ kind: "swapped" as const, pieceIds: ["c", "d"], answerIds: ["c", "d"] }], answers: ["c", "d"] };
const start = (r: any, o?: any) => { const x = startWhatsMissing(r, o); if (!x.ok) throw new Error("bad"); return x.state; };
const finding = (r: any) => finishWhatsMissingTransition(readyWhatsMissing(start(r)));

describe("whats-missing-play", () => {
  it("refuses invalid rounds", () => {
    const bad = (r: any) => expect(startWhatsMissing(r)).toEqual({ ok: false, reason: "invalid-round" });
    bad({ ...removed, changes: [] }); bad({ ...removed, answers: [] });
    bad({ ...removed, answers: ["a", "a"] }); bad({ ...removed, answers: ["zzz"] });
  });
  it("sets goal without naming answers; reduced motion picks simple", () => {
    const s = start(removed); expect(s.phase).toBe("study"); expect(s.transition).toBe("cloud");
    expect(s.goal).toMatch(/missing/i); expect(s.goal).not.toMatch(/\b[ab]\b.*png/);
    expect(start(moved).goal).toMatch(/tap/i);
    expect(start(moved, { reducedMotion: true })).toMatchObject({ transition: "simple", reducedMotion: true });
  });
  it("removal: pictured choices from before, correct and wrong guesses", () => {
    let s = finding(removed);
    expect(whatsMissingChoices(s).map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    expect(whatsMissingScene(s)).toHaveLength(2);
    s = guessWhatsMissing(s, "c"); s = guessWhatsMissing(s, "c");
    expect(s.wrong).toEqual(["c"]); expect(s.phase).toBe("finding");
    s = guessWhatsMissing(s, "a"); s = guessWhatsMissing(s, "a");
    expect(whatsMissingProgress(s)).toEqual({ found: 1, total: 2, complete: false });
    s = guessWhatsMissing(s, "b");
    expect(s.phase).toBe("revealed"); expect(whatsMissingScene(s)).toHaveLength(4);
    expect(whatsMissingProgress(s).complete).toBe(true);
  });
  it("moved and swapped: tap changed objects on the after scene", () => {
    let s = finding(moved);
    expect(whatsMissingChoices(s)).toHaveLength(4);
    expect(guessWhatsMissing(s, "c").phase).toBe("revealed");
    s = finding(swapped); s = guessWhatsMissing(s, "c");
    expect(whatsMissingProgress(s).found).toBe(1); expect(s.phase).toBe("finding");
    expect(guessWhatsMissing(s, "d").phase).toBe("revealed");
  });
  it("ignores guesses outside finding", () => {
    const s = start(removed);
    expect(guessWhatsMissing(s, "a")).toBe(s);
    const t = readyWhatsMissing(s); expect(guessWhatsMissing(t, "a")).toBe(t);
  });
  it("peek keeps found and Ready resumes", () => {
    let s = guessWhatsMissing(finding(removed), "a");
    s = peekWhatsMissing(s);
    expect(s.phase).toBe("study"); expect(s.peeks).toBe(1); expect(s.found).toEqual(["a"]);
    expect(whatsMissingScene(s)).toHaveLength(4);
    s = finishWhatsMissingTransition(readyWhatsMissing(s));
    expect(s.phase).toBe("finding"); expect(s.found).toEqual(["a"]);
    expect(peekWhatsMissing(readyWhatsMissing(start(removed))).peeks).toBe(0);
  });
  it("reveal from finding or transition", () => {
    expect(revealWhatsMissing(readyWhatsMissing(start(removed))).phase).toBe("revealed");
    expect(revealWhatsMissing(start(removed)).phase).toBe("study");
  });
  it("exit during transition is final", () => {
    let s = exitWhatsMissing(readyWhatsMissing(start(removed)));
    for (const f of [finishWhatsMissingTransition, readyWhatsMissing, peekWhatsMissing,
      revealWhatsMissing, (x: any) => guessWhatsMissing(x, "a"), exitWhatsMissing]) s = f(s);
    expect(s.phase).toBe("exited"); expect(s.found).toEqual([]);
  });
  it("never mutates the round or the real camp", () => {
    const camp = before.map((p) => ({ ...p }));
    const r = createWhatsMissingRound(camp, { random: () => 0 });
    if (!r.ok) throw new Error();
    const snap = JSON.stringify([camp, r.round]);
    let s = finding(r.round); s = guessWhatsMissing(s, r.round.answers[0]!);
    whatsMissingScene(s).forEach((p) => { p.spot = "hacked"; });
    whatsMissingChoices(s).forEach((p) => { p.spot = "hacked"; });
    expect(JSON.stringify([camp, r.round])).toBe(snap);
  });
});

import { describe, expect, it } from "vitest";
import { guessWhoAmI, revealWhoAmIClue, startWhoAmI, startWhoAmIFrom808, whoAmIMysteryLabel } from "./who-am-i-reveal";
const round = { target:{id:"a",name:"Mosshorn",art:"/a.png",fact:"It naps in moss."},
 choices:[{id:"a",name:"Mosshorn",art:"/a.png"},{id:"b",name:"Pip",art:"/b.png"}], clues:["It likes moss.","It has a horn."] };
describe("who-am-i reveal", () => {
 it("keeps the label neutral, reveals stepwise, retries then solves", () => {
  const s = startWhoAmI(round); if (!s.ok) throw new Error("invalid");
  expect(whoAmIMysteryLabel(s.state)).not.toContain("Mosshorn");
  const r = revealWhoAmIClue(s.state); expect(r.revealedClues).toBe(1);
  const wrong = guessWhoAmI(r, "b"); expect(wrong.solved).toBe(false);
  expect(guessWhoAmI(wrong, "a").solved).toBe(true);
 });
 it("rejects a clue naming the target", () => {
  expect(startWhoAmI({ ...round, clues:["It is a Mosshorn."] }).ok).toBe(false);
 });
 it("starts from an #808 built round plus a caller-supplied fact", () => {
  const built = { ok: true as const, targetId: "a", clues: round.clues, choices: round.choices };
  const s = startWhoAmIFrom808(built, "It naps in moss.");
  expect(s.ok).toBe(true);
  if (s.ok) expect(s.state.targetId).toBe("a");
  expect(startWhoAmIFrom808({ ok: false, reason: "ambiguous" }, "It naps in moss.").ok).toBe(false);
  expect(startWhoAmIFrom808(built, " ").ok).toBe(false);
 });
});

import { describe, expect, it } from "vitest";
import { createWhatsMissingRound } from "./whats-missing-scene";
const pieces = ["lantern","banner","blanket","wagon"].map((id,i)=>({id,name:id,art:`/${id}.png`,spot:`s${i}`}));
describe("whats-missing-scene", () => {
 it("removes one piece on a copy, input unmutated", () => {
  const before = JSON.stringify(pieces);
  const r = createWhatsMissingRound(pieces, { random: () => 0 });
  if (!r.ok) throw new Error("refused");
  expect(r.round.after).toHaveLength(3); expect(r.round.answers).toHaveLength(1);
  expect(JSON.stringify(pieces)).toBe(before);
 });
 it("refuses a sparse camp", () => {
  expect(createWhatsMissingRound(pieces.slice(0,2))).toMatchObject({ ok:false, reason:"too-few-pieces", have:2 });
 });
});

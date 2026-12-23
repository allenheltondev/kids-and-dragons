import { describe, expect, it } from "vitest";
import { finishWhatsMissingTransition, guessWhatsMissing, readyWhatsMissing, startWhatsMissing } from "./whats-missing-play";
const piece=(id:string,spot:string)=>({id,name:id,art:`/${id}.png`,spot});
const before=[piece("lantern","s1"),piece("banner","s2"),piece("blanket","s3")];
const round={before,after:before.slice(1),
 changes:[{kind:"removed" as const,pieceIds:["lantern"],answerIds:["lantern"]}],
 answers:["lantern"],difficulty:"easy" as const};
describe("whats-missing-play", () => {
 it("studies, transitions, retries and reveals on completion", () => {
  const s = startWhatsMissing(round); if (!s.ok) throw new Error("invalid");
  expect(guessWhatsMissing(s.state, "lantern").found).toEqual([]);
  const finding = finishWhatsMissingTransition(readyWhatsMissing(s.state));
  const wrong = guessWhatsMissing(finding, "banner");
  expect(wrong.phase).toBe("finding");
  expect(guessWhatsMissing(wrong, "lantern").phase).toBe("revealed");
 });
});

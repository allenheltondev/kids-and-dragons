import { describe, expect, it } from "vitest";
import { dealHabitatConcentration, habitatModeAvailable } from "./habitat-concentration";
const rel = (c:string,h:string)=>({creature:{id:c,name:c,art:`/${c}.png`},habitat:{id:h,name:h,art:`/${h}.png`},explanation:`${c} lives in ${h}.`});
describe("habitat-concentration", () => {
 it("deals creature+home pairs and excludes a shared home", () => {
  const rels=[rel("a","pond"),rel("b","pond"),rel("c","cave"),rel("d","tree")];
  expect(habitatModeAvailable(rels)).toBe(true);
  const d=dealHabitatConcentration(rels,{pairs:2,random:()=>0}); if(!d.ok) throw new Error("refused");
  expect(d.state.cards).toHaveLength(4);
  expect(d.state.cards.map(c=>c.picture.id)).not.toContain("a");
 });
});

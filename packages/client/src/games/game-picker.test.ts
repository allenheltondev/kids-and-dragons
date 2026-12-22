import { describe, expect, it } from "vitest";
import { gameAvailability, gameShellReduce, initialGameShell } from "./game-picker";
const rich = { creatures: [{id:"a",name:"A",art:"/a.png"},{id:"b",name:"B",art:"/b.png"},{id:"c",name:"C",art:"/c.png"}],
  settings: [{id:"s",name:"S",art:"/s.png"}], friends: [{id:"f",name:"F",art:"/f.png"}], campPieces: [{id:"p",name:"P",art:"/p.png"}] };
describe("game picker (#803)", () => {
  it("offers four illustrated games, ready with discoveries", () => {
    const a = gameAvailability(rich); expect(a).toHaveLength(4);
    expect(a.every((g) => g.art && g.available)).toBe(true);
  });
  it("explains missing discoveries and hides unfinished in production", () => {
    expect(gameAvailability({})[0]!.reason).toBe("needs-discoveries");
    expect(gameAvailability(rich, { production: true, finished: { "who-am-i": false } })).toHaveLength(3);
  });
  it("shell: repeated start is a no-op, exit cleans pending", () => {
    const avail = gameAvailability(rich)[0]!;
    let s = gameShellReduce(initialGameShell({ heroId: "h", crewId: null }), { type: "open-picker" });
    s = gameShellReduce(s, { type: "start", availability: avail });
    const again = gameShellReduce(s, { type: "start", availability: avail });
    expect(again.round).toBe(s.round);
    s = gameShellReduce(s, { type: "pending", id: "timer" });
    expect(gameShellReduce(s, { type: "exit" })).toMatchObject({ screen: "camp", pending: [] });
  });
});

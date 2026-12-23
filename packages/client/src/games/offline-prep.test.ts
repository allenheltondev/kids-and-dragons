import { describe, expect, it } from "vitest";
import { assessOfflineReadiness, planOfflinePrep, prepareOfflineGames } from "./offline-prep";
const input = { catalog: { creatures: [{ id: "c", name: "C", art: "/c.png" }], settings: [], friends: [], campPieces: [] },
  availableGameIds: ["who-am-i" as const], gameCode: { "who-am-i": ["/code/who.js"] }, householdId: "home-1" };
describe("offline prep (#804)", () => {
  it("requires only game code + eligible art", () => {
    expect(planOfflinePrep(input).requiredUrls).toEqual(["/code/who.js", "/c.png"]);
  });
  it("ready only when everything is cached; partial loss is not ready", () => {
    expect(assessOfflineReadiness({ ...input, cachedUrls: ["/code/who.js", "/c.png"] }).ready).toBe(true);
    expect(assessOfflineReadiness({ ...input, cachedUrls: ["/code/who.js"] })).toMatchObject({ ready: false, reason: "partial", missing: ["/c.png"] });
  });
  it("interrupted download recovers by fetching only the missing urls", async () => {
    const got: string[] = [];
    const r = await prepareOfflineGames({ ...input, cachedUrls: ["/code/who.js"] }, { fetchUrl: async (u) => { got.push(u); } });
    expect(got).toEqual(["/c.png"]); expect(r.ready).toBe(true);
  });
});

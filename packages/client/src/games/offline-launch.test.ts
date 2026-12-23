import { describe, expect, it } from "vitest";
import { OFFLINE_CHECKS, OFFLINE_GAMES, OFFLINE_STORAGE_KEYS, coldLaunchOffline, offlineSessionReduce, prepareOfflineBook, queueOfflineCampEdit, recordOfflineChecks, verifyReconnect, type SavedBook } from "./offline-launch";
const e = (id: string, art: string | null = `/${id}.webp`) => ({ id, name: id, art });
const book = (): SavedBook => ({ householdId: "h1", selectedHeroId: "hero-a", selectedCrewId: "crew-a",
  crews: [
    { crewId: "crew-a", heroId: "hero-a", xp: 40, campLayout: { a: 1, b: { x: [1, 2], y: 2 } },
      catalog: { creatures: [e("c1"), e("c2"), e("c1")], settings: [e("s1")], friends: [e("f1"), e("f2")], campPieces: [e("p1")], pictures: [], buddy: e("f1") } },
    { crewId: "crew-b", heroId: "hero-b", xp: 9, campLayout: {}, catalog: { creatures: [e("secret")], settings: [], friends: [], campPieces: [], buddy: null } },
  ], queuedCampEdits: [{ id: "q1", kind: "camp:move" }] });
const req = { "hide-and-seek": ["/code/h.js"], "who-am-i": ["/c1.webp"], "whats-missing": [], concentration: [] };
const prep = (over = {}) => prepareOfflineBook({ book: book(), cachedAssets: ["/code/h.js", "/c1.webp"], requiredAssets: req, ...over }).storage;
describe("offline launch (#814)", () => {
  it("prepares pinned keys and launches cold", () => {
    const st = prep();
    expect(Object.keys(st).sort()).toEqual(Object.values(OFFLINE_STORAGE_KEYS).sort());
    const r = coldLaunchOffline(st);
    expect(r).toMatchObject({ ok: true, status: "restored", xp: 40, crewId: "crew-a" });
    expect(r.catalog.creatures.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(r.session.available).toEqual(OFFLINE_GAMES.filter((g) => r.games[g].available));
    expect(JSON.stringify(r)).not.toContain("secret");
  });
  it("reports launch failures without leaking", () => {
    const st = prep();
    const { [OFFLINE_STORAGE_KEYS.assets]: _a, ...noAssets } = st;
    const { [OFFLINE_STORAGE_KEYS.book]: _b, ...noBook } = st;
    expect(coldLaunchOffline(noAssets).status).toBe("not-prepared");
    expect(coldLaunchOffline(noBook).status).toBe("no-saved-book");
    expect(coldLaunchOffline({ ...st, [OFFLINE_STORAGE_KEYS.book]: "{" }).status).toBe("corrupt-storage");
    const h = coldLaunchOffline(st, { householdId: "other" });
    expect(h).toMatchObject({ ok: false, status: "household-changed", xp: 0, queuedCampEdits: [] });
    expect(h.catalog.buddy).toBeNull();
  });
  it("sparse book, unknown crew, missing artwork and downloads", () => {
    expect(coldLaunchOffline(prep(), { crewId: "nope" }).games["who-am-i"].reason).toBe("needs-discoveries");
    const r = coldLaunchOffline(prep({ cachedAssets: [], missingArt: ["/c1.webp"] }));
    expect(r.games["hide-and-seek"]).toMatchObject({ available: false, reason: "needs-download" });
    expect(r.games["who-am-i"]).toMatchObject({ reason: "missing-artwork", missing: ["/c1.webp"] });
    expect(r.catalog.creatures[0]!.art).toBeNull();
    expect(r.games.concentration.available).toBe(true);
  });
  it("plays each game, handoff and habitat matching", () => {
    let s = coldLaunchOffline(prep()).session;
    s = offlineSessionReduce(s, { type: "open-picker" });
    for (const g of s.available) {
      s = offlineSessionReduce(s, { type: "start", game: g });
      s = offlineSessionReduce(s, { type: "handoff" });
      s = offlineSessionReduce(s, { type: "habitat-match" });
      s = offlineSessionReduce(s, { type: "replay" });
      s = offlineSessionReduce(s, { type: "finish" });
    }
    expect(s.finished).toEqual(s.available);
    expect(s).toMatchObject({ screen: "picker", handoff: true, habitatMatched: true });
    const bad = offlineSessionReduce(offlineSessionReduce(coldLaunchOffline(prep({ cachedAssets: [] })).session, { type: "open-picker" }), { type: "start", game: "who-am-i" });
    expect(bad.screen).toBe("picker"); expect(bad.message).toBeTruthy();
  });
  it("reconnect: no game writes, edits survive, key order ignored", () => {
    const st = prep(); const before = coldLaunchOffline(st);
    const snap = JSON.stringify(st);
    expect(verifyReconnect(before, st).ok).toBe(true);
    expect(JSON.stringify(st)).toBe(snap);
    const q = queueOfflineCampEdit(st, { id: "q2", kind: "camp:place" });
    expect(q.queued).toBe(true);
    expect(queueOfflineCampEdit(q.storage, { id: "q2", kind: "camp:place" })).toMatchObject({ queued: false, reason: "duplicate" });
    expect(queueOfflineCampEdit(st, { id: "g", kind: "gameplay:xp" })).toMatchObject({ queued: false, reason: "gameplay-write-refused" });
    expect(verifyReconnect(before, q.storage).ok).toBe(true);
    const b = book(); b.crews[0]!.campLayout = { b: { y: 2, x: [1, 2] }, a: 1 };
    expect(verifyReconnect(before, { ...st, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(b) }).ok).toBe(true);
    b.crews[0]!.campLayout = { a: 1, b: { x: [2, 1], y: 2 } }; b.crews[0]!.xp = 41; b.queuedCampEdits = [];
    expect(verifyReconnect(before, { ...st, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(b), [OFFLINE_STORAGE_KEYS.queuedCampEdits]: "[]" }).violations)
      .toEqual(["xp-changed", "camp-layout-changed", "queued-camp-edits-lost"]);
  });
  it("records checks in pinned order, absent as not-run", () => {
    const r = recordOfflineChecks({ "crew-isolation": "passed", "sparse-book": "failed", "cold-offline-launch": "passed", handoff: "failed", "who-am-i": "passed" });
    expect(r.passed).toEqual(["cold-offline-launch", "who-am-i", "crew-isolation"]);
    expect(r.failed).toEqual(["handoff", "sparse-book"]);
    expect(r.notRun).toHaveLength(OFFLINE_CHECKS.length - 5);
    expect(r.complete).toBe(false);
  });
});

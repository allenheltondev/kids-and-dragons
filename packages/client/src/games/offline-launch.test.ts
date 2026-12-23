import { describe, expect, it } from "vitest";
import {
  OFFLINE_STORAGE_KEYS as K, coldLaunchOffline, offlineSessionReduce, prepareOfflineBook, queueOfflineCampEdit,
  recordOfflineChecks, verifyReconnect, type SavedBook,
} from "./offline-launch";

const e = (id: string, art: string | null = `/${id}.png`) => ({ id, name: id, art });
const book = (): SavedBook => ({
  householdId: "h1", selectedHeroId: "hero-a", selectedCrewId: "crew-a",
  crews: [
    { crewId: "crew-a", heroId: "hero-a", xp: 40, campLayout: { a: 1, b: { x: 1, y: [1, 2] } },
      catalog: { creatures: [e("c1"), e("c2"), e("c1")], settings: [e("s1")], friends: [e("f1")], campPieces: [e("p1")], buddy: e("f1") } },
    { crewId: "crew-b", heroId: "hero-b", xp: 9, campLayout: {},
      catalog: { creatures: [e("secret")], settings: [], friends: [], campPieces: [], buddy: null } },
  ],
  queuedCampEdits: [{ id: "q1", kind: "camp:move" }],
});
const prep = (b = book(), extra: { missingArt?: string[]; required?: Record<string, string[]> } = {}) =>
  prepareOfflineBook({ book: b, cachedAssets: ["/g.js"], requiredAssets: (extra.required ?? { "who-am-i": ["/g.js"] }) as never, missingArt: extra.missingArt }).storage;

describe("offline launch (#814)", () => {
  it("prepares without mutating and restores cold", () => {
    const b = book(); const snap = JSON.stringify(b);
    const storage = prep(b);
    expect(JSON.stringify(b)).toBe(snap);
    const r = coldLaunchOffline(storage);
    expect(r).toMatchObject({ ok: true, status: "restored", xp: 40 });
    expect(r.catalog.creatures.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(r.catalog.pictures).toEqual([]);
    expect(r.session.available).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(JSON.stringify(r)).not.toContain("secret");
  });
  it("reports failure statuses", () => {
    const s = prep();
    expect(coldLaunchOffline({}).status).toBe("not-prepared");
    expect(coldLaunchOffline({ [K.book]: s[K.book]! }).status).toBe("not-prepared");
    expect(coldLaunchOffline({ [K.assets]: s[K.assets]! }).status).toBe("no-saved-book");
    expect(coldLaunchOffline({ ...s, [K.book]: "{" }).status).toBe("corrupt-storage");
    expect(coldLaunchOffline(s, { householdId: "other" })).toMatchObject({ ok: false, status: "household-changed", xp: 0, queuedCampEdits: [] });
  });
  it("isolates crews and handles unknown crew", () => {
    const r = coldLaunchOffline(prep(), { heroId: "hero-b", crewId: "crew-b" });
    expect(r.catalog.creatures.map((c) => c.id)).toEqual(["secret"]);
    expect(r.xp).toBe(9);
    const u = coldLaunchOffline(prep(), { crewId: "nope" });
    expect(u).toMatchObject({ ok: true, xp: 0, crewId: "nope" });
    expect(u.catalog.buddy).toBeNull();
    expect(u.games["who-am-i"].reason).toBe("needs-discoveries");
  });
  it("honest about missing artwork and sparse books", () => {
    const r = coldLaunchOffline(prep(book(), { missingArt: ["/c1.png"], required: { "who-am-i": ["/c1.png"] } }));
    expect(r.catalog.creatures[0]?.art).toBeNull();
    expect(r.games["who-am-i"]).toEqual({ available: false, reason: "missing-artwork", missing: ["/c1.png"] });
    const d = coldLaunchOffline(prep(book(), { required: { "who-am-i": ["/nope.js"] } }));
    expect(d.games["who-am-i"].reason).toBe("needs-download");
    const sparse = book(); sparse.crews[0]!.catalog = { creatures: [e("c1")], settings: [], friends: [], campPieces: [], buddy: null };
    const sp = coldLaunchOffline(prep(sparse, { required: { "who-am-i": ["/nope.js"] } }));
    expect(sp.status).toBe("restored");
    expect(sp.session.available).toEqual([]);
    expect(sp.games["who-am-i"]).toEqual({ available: false, reason: "needs-discoveries", missing: ["/nope.js"] });
  });
  it("plays the journey, finishing and replaying each game, with handoff and habitat match", () => {
    const b = book();
    b.crews[0]!.catalog.pictures = [e("p1"), e("p2"), e("p3")];
    const storage = prepareOfflineBook({ book: b, cachedAssets: [], requiredAssets: {} }).storage;
    const before = JSON.stringify(storage);
    const r = coldLaunchOffline(storage);
    expect(r.session.available).toHaveLength(4);
    let s = offlineSessionReduce(r.session, { type: "open-picker" });
    for (const g of r.session.available) {
      s = offlineSessionReduce(s, { type: "start", game: g });
      s = offlineSessionReduce(s, { type: "handoff" });
      s = offlineSessionReduce(s, { type: "habitat-match" });
      s = offlineSessionReduce(s, { type: "replay" });
      s = offlineSessionReduce(s, { type: "finish" });
    }
    expect(s.finished).toEqual(r.session.available);
    expect(s).toMatchObject({ screen: "picker", handoff: true, habitatMatched: true });
    expect(Object.values(s.replays)).toEqual([1, 1, 1, 1]);
    expect(offlineSessionReduce(s, { type: "back" }).screen).toBe("camp");
    expect(JSON.stringify(storage)).toBe(before);
  });
  it("refuses unavailable games and no-ops", () => {
    const r = coldLaunchOffline(prep(book(), { required: { concentration: ["/nope.js"] } }));
    const p = offlineSessionReduce(r.session, { type: "open-picker" });
    const m = offlineSessionReduce(p, { type: "start", game: "concentration" });
    expect(m.screen).toBe("picker"); expect(m.message).toBeTruthy();
    expect(offlineSessionReduce(r.session, { type: "start", game: "who-am-i" })).toEqual(r.session);
    expect(offlineSessionReduce(r.session, { type: "finish" })).toEqual(r.session);
  });
  it("queues legitimate edits only, and reconnect verifies", () => {
    const storage = prep();
    const launch = coldLaunchOffline(storage);
    expect(queueOfflineCampEdit(storage, { id: "g", kind: "gameplay:xp" })).toMatchObject({ queued: false, reason: "gameplay-write-refused" });
    expect(queueOfflineCampEdit(storage, { id: "q1", kind: "camp:move" })).toMatchObject({ queued: false, reason: "duplicate" });
    const q = queueOfflineCampEdit(storage, { id: "q2", kind: "camp:place" });
    expect(q.queued).toBe(true);
    expect(storage[K.queuedCampEdits]).not.toContain("q2");
    expect(coldLaunchOffline(q.storage).queuedCampEdits.map((x) => x.id)).toEqual(["q1", "q2"]);
    expect(verifyReconnect(launch, q.storage)).toMatchObject({ ok: true, violations: [] });
    // reordered keys are not a change
    const bk = JSON.parse(storage[K.book]!);
    bk.crews[0].campLayout = { b: { y: [1, 2], x: 1 }, a: 1 };
    expect(verifyReconnect(launch, { ...storage, [K.book]: JSON.stringify(bk) }).ok).toBe(true);
    bk.crews[0].campLayout.b.y = [2, 1]; bk.crews[0].xp = 41;
    expect(verifyReconnect(launch, { ...storage, [K.book]: JSON.stringify(bk) }).violations).toEqual(["xp-changed", "camp-layout-changed"]);
    const bad = { ...storage, [K.queuedCampEdits]: JSON.stringify([{ id: "z", kind: "gameplay:x" }]) };
    expect(verifyReconnect(launch, bad).violations).toEqual(["queued-camp-edits-lost", "gameplay-writes-queued"]);
    expect(verifyReconnect(launch, {}).violations).toEqual(["saved-book-lost"]);
  });
  it("records checks honestly in pinned order", () => {
    const r = recordOfflineChecks({ "crew-isolation": "passed", "sparse-book": "failed", "cold-offline-launch": "passed", handoff: "failed", "who-am-i": "passed" });
    expect(r.passed).toEqual(["cold-offline-launch", "who-am-i", "crew-isolation"]);
    expect(r.failed).toEqual(["handoff", "sparse-book"]);
    expect(r.notRun).toHaveLength(7);
    expect(r.complete).toBe(false);
  });
});

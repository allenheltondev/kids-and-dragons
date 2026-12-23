import { describe, expect, it } from "vitest";
import {
  OFFLINE_CHECKS, OFFLINE_STORAGE_KEYS as K, coldLaunchOffline, offlineSessionReduce, prepareOfflineBook,
  queueOfflineCampEdit, recordOfflineChecks, verifyReconnect, type SavedBook, type Action,
} from "./offline-launch";

const e = (id: string, art: string | null = `/art/${id}.webp`) => ({ id, name: id, art });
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
const required = { "hide-and-seek": ["/g/h.js"], "who-am-i": ["/g/w.js"], "whats-missing": ["/g/m.js"], concentration: ["/g/c.js"] };
const cached = ["/g/h.js", "/g/w.js", "/g/m.js", "/g/c.js"];
const prep = (b = book(), over: Partial<Parameters<typeof prepareOfflineBook>[0]> = {}) =>
  prepareOfflineBook({ book: b, cachedAssets: cached, requiredAssets: required, ...over }).storage;

describe("offline launch (#814)", () => {
  it("restores from seeded storage and plays every game, with replay, handoff and habitat match", () => {
    const storage = prep(); const frozen = JSON.stringify(storage);
    const r = coldLaunchOffline(storage);
    expect(r.status).toBe("restored");
    expect(r.catalog.creatures.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(r.games["concentration"].available).toBe(true); // creatures + friends = 3
    expect(r.session.available).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    let s = offlineSessionReduce(r.session, { type: "open-picker" });
    for (const g of r.session.available) {
      s = offlineSessionReduce(s, { type: "start", game: g });
      if (g === "hide-and-seek") s = offlineSessionReduce(s, { type: "handoff" });
      if (g === "concentration") s = offlineSessionReduce(s, { type: "habitat-match" });
      s = offlineSessionReduce(s, { type: "replay" });
      s = offlineSessionReduce(s, { type: "finish" });
    }
    expect(s.finished).toEqual(r.session.available);
    expect(s.handoff && s.habitatMatched).toBe(true);
    expect(Object.values(s.replays)).toEqual([1, 1, 1, 1]);
    expect(JSON.stringify(storage)).toBe(frozen);
  });

  it("fails honestly on missing or broken storage", () => {
    const ok = prep();
    const noAssets = { [K.book]: ok[K.book] };
    expect(coldLaunchOffline(noAssets).status).toBe("not-prepared");
    expect(coldLaunchOffline({ [K.assets]: ok[K.assets] }).status).toBe("no-saved-book");
    expect(coldLaunchOffline({ ...ok, [K.book]: "{" }).status).toBe("corrupt-storage");
    expect(coldLaunchOffline(ok, { householdId: "other" })).toMatchObject({ ok: false, status: "household-changed", xp: 0 });
  });

  it("sparse book restores but advertises no unplayable game", () => {
    const b = book(); b.crews[0].catalog = { creatures: [e("c1")], settings: [], friends: [], campPieces: [], buddy: null };
    const r = coldLaunchOffline(prep(b));
    expect(r.ok).toBe(true);
    expect(r.session.available).toEqual([]);
    const s = offlineSessionReduce(offlineSessionReduce(r.session, { type: "open-picker" }), { type: "start", game: "who-am-i" });
    expect(s.screen).toBe("picker"); expect(s.message).toBeTruthy();
  });

  it("missing artwork is restored as null and blocks only games requiring it", () => {
    const r = coldLaunchOffline(prep(book(), {
      missingArt: ["/art/p1.webp"], requiredAssets: { ...required, "whats-missing": ["/art/p1.webp"] },
      cachedAssets: [...cached, "/art/p1.webp"],
    }));
    expect(r.catalog.campPieces[0].art).toBeNull();
    expect(r.games["whats-missing"]).toMatchObject({ available: false, reason: "missing-artwork", missing: ["/art/p1.webp"] });
    expect(r.games["who-am-i"].available).toBe(true);
    expect(coldLaunchOffline(prep(book(), { cachedAssets: [] })).games["who-am-i"].reason).toBe("needs-download");
  });

  it("isolates crews", () => {
    const r = coldLaunchOffline(prep());
    expect(JSON.stringify(r)).not.toContain("secret");
    const b = coldLaunchOffline(prep(), { crewId: "crew-b", heroId: "hero-b" });
    expect(b.xp).toBe(9);
    const unknown = coldLaunchOffline(prep(), { crewId: "nope" });
    expect(unknown).toMatchObject({ ok: true, xp: 0 });
    expect(unknown.games["who-am-i"].reason).toBe("needs-discoveries");
  });

  it("reconnect: queued edits survive, gameplay writes are refused, drift is flagged", () => {
    const storage = prep(); const before = coldLaunchOffline(storage);
    expect(queueOfflineCampEdit(storage, { id: "g", kind: "gameplay:xp" })).toMatchObject({ queued: false, reason: "gameplay-write-refused" });
    expect(queueOfflineCampEdit(storage, { id: "q1", kind: "camp:move" })).toMatchObject({ queued: false, reason: "duplicate" });
    const q = queueOfflineCampEdit(storage, { id: "q2", kind: "camp:place" });
    expect(q.queued).toBe(true);
    expect(verifyReconnect(before, q.storage)).toMatchObject({ ok: true, violations: [] });
    // same layout, keys reordered: unchanged
    const bk = JSON.parse(storage[K.book]);
    bk.crews[0].campLayout = { b: { y: [1, 2], x: 1 }, a: 1 };
    expect(verifyReconnect(before, { ...storage, [K.book]: JSON.stringify(bk) }).ok).toBe(true);
    bk.crews[0].campLayout.b.y = [2, 1]; bk.crews[0].xp = 41;
    expect(verifyReconnect(before, { ...storage, [K.book]: JSON.stringify(bk) }).violations).toEqual(["xp-changed", "camp-layout-changed"]);
    expect(verifyReconnect(before, { ...storage, [K.queuedCampEdits]: JSON.stringify([{ id: "z", kind: "gameplay:x" }]) }).violations)
      .toEqual(["queued-camp-edits-lost", "gameplay-writes-queued"]);
    expect(verifyReconnect(before, {}).violations).toContain("saved-book-lost");
    expect(coldLaunchOffline(q.storage).queuedCampEdits.map((x) => x.id)).toEqual(["q1", "q2"]);
  });

  it("session navigation", () => {
    const r = coldLaunchOffline(prep());
    const run = (...a: Action[]) => a.reduce(offlineSessionReduce, r.session);
    expect(run({ type: "start", game: "who-am-i" }).screen).toBe("camp");
    expect(run({ type: "open-picker" }, { type: "start", game: "who-am-i" }, { type: "start", game: "concentration" }).gameId).toBe("who-am-i");
    expect(run({ type: "open-picker" }, { type: "start", game: "who-am-i" }, { type: "back" }).finished).toEqual([]);
    expect(run({ type: "open-picker" }, { type: "start", game: "who-am-i" }, { type: "exit" })).toMatchObject({ screen: "camp", gameId: null });
  });

  it("records checks in pinned order and never counts absent checks as passed", () => {
    const out = recordOfflineChecks({ "crew-isolation": "passed", "sparse-book": "failed", "cold-offline-launch": "passed", handoff: "failed", "who-am-i": "passed" });
    expect(out.passed).toEqual(["cold-offline-launch", "who-am-i", "crew-isolation"]);
    expect(out.failed).toEqual(["handoff", "sparse-book"]);
    expect(out.complete).toBe(false);
    expect(recordOfflineChecks(Object.fromEntries(OFFLINE_CHECKS.map((c) => [c, "passed"]))).complete).toBe(true);
  });
});

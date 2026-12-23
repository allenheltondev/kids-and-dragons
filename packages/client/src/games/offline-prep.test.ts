import { describe, expect, it } from "vitest";
import {
  assessOfflineReadiness,
  planOfflinePrep,
  prepareOfflineGames,
  requiredOfflineUrls,
  type OfflinePrepInput,
} from "./offline-prep";

const e = (id: string, art: string | null) => ({ id, kind: "creature" as const, name: id, art, source: "household" as const });
const base = (over: Partial<OfflinePrepInput> = {}): OfflinePrepInput => ({
  catalog: {
    creatures: [e("a", "/art/a.webp"), e("n", null)],
    settings: [e("s", "/art/s.webp")],
    friends: [e("f", "/art/f.webp")],
    campPieces: [e("p", "/art/p.webp")],
    pictures: [e("a", "/art/a.webp")],
    buddy: e("f", "/art/f.webp"),
    characters: [e("c", "/art/c.webp")],
  },
  availableGameIds: ["who-am-i", "concentration"],
  gameCode: { "who-am-i": ["/c/w.js", "/c/shared.js"], concentration: ["/c/shared.js", "/c/c.js"], "hide-and-seek": ["/c/h.js"] },
  householdId: "h1",
  ...over,
});
const all = (i: OfflinePrepInput) => requiredOfflineUrls(i);

describe("offline prep", () => {
  it("requires code first, then eligible art, deduped, never unavailable code or characters", () => {
    expect(all(base())).toEqual(["/c/w.js", "/c/shared.js", "/c/c.js", "/art/a.webp", "/art/s.webp", "/art/f.webp", "/art/p.webp"]);
  });
  it("leaves journal urls out", () => {
    expect(all(base({ journalUrls: ["/art/s.webp"] }))).not.toContain("/art/s.webp");
  });
  it("has no games with none available", () => {
    const plan = planOfflinePrep(base({ availableGameIds: [] }));
    expect(plan).toMatchObject({ ready: false, reason: "no-games", requiredUrls: [] });
  });
  it("is ready only when everything is cached; partial after eviction", () => {
    const urls = all(base());
    expect(planOfflinePrep(base({ cachedUrls: urls })).reason).toBe("ready");
    const lost = urls.filter((u) => u !== "/art/s.webp");
    const r = assessOfflineReadiness(base({ cachedUrls: lost }));
    expect(r).toEqual({ ready: false, missing: ["/art/s.webp"], partial: true, reason: "needs-download" });
    expect(assessOfflineReadiness(base()).partial).toBe(false);
  });
  it("is not ready for another household", () => {
    const p = planOfflinePrep(base({ cachedUrls: all(base()), preparedFor: "h0" }));
    expect(p).toMatchObject({ ready: false, reason: "household-changed" });
  });
  it("prioritizes code over budget and never evicts required or journal urls", () => {
    const urls = all(base());
    const sizes = Object.fromEntries(urls.map((u) => [u, 10]));
    const p = planOfflinePrep(base({ sizes, budgetBytes: 35, cachedUrls: ["/j/book.json", "/old.webp"], journalUrls: ["/j/book.json"] }));
    expect(p.toFetch).toEqual(urls.slice(0, 3));
    expect(p.missingAfterBudget).toEqual(urls.slice(3));
    expect(p).toMatchObject({ ready: false, reason: "over-budget", totalBytes: 30, evictCandidates: ["/old.webp"] });
  });
  it("fingerprints deterministically per household and set", () => {
    expect(planOfflinePrep(base()).fingerprint).toBe(planOfflinePrep(base()).fingerprint);
    expect(planOfflinePrep(base({ householdId: "h2" })).fingerprint).not.toBe(planOfflinePrep(base()).fingerprint);
  });
  it("fetches only missing urls, survives interruption, then recovers", async () => {
    const urls = all(base());
    const cache = new Set(urls.slice(0, 2));
    let calls = 0;
    const flaky = async (u: string) => {
      if (++calls === 3) throw new Error("offline");
      cache.add(u);
    };
    const first = await prepareOfflineGames(base({ cachedUrls: cache }), { fetchUrl: flaky });
    expect(first).toMatchObject({ ready: false, reason: "interrupted", fetched: [urls[2], urls[3]] });
    expect(first.missing).toEqual(urls.slice(4));
    const fetchedAgain: string[] = [];
    const second = await prepareOfflineGames(base({ cachedUrls: cache }), {
      fetchUrl: async (u) => {
        fetchedAgain.push(u);
        cache.add(u);
      },
    });
    expect(fetchedAgain).toEqual(urls.slice(4));
    expect(second).toMatchObject({ ready: true, reason: "ready", missing: [] });
  });
  it("treats a refused response as interruption", async () => {
    const r = await prepareOfflineGames(base(), { fetchUrl: async () => ({ ok: false }) });
    expect(r).toMatchObject({ ready: false, reason: "interrupted", fetched: [] });
  });
});

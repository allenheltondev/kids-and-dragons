import { describe, expect, it } from "vitest";
import {
  assessOfflineReadiness,
  planOfflinePrep,
  prepareOfflineGames,
  requiredOfflineUrls,
  type OfflinePrepInput,
} from "./offline-prep";

const base = (over: Partial<OfflinePrepInput> = {}): OfflinePrepInput => ({
  catalog: {
    creatures: [{ art: "/a/c1.webp" }, { art: "/a/c2.webp" }],
    settings: [{ art: "/a/s1.webp" }],
    friends: [{ art: "/a/f1.webp" }],
    campPieces: [{ art: null }],
    pictures: [{ art: "/a/c1.webp" }],
    buddy: { art: "/a/f1.webp" },
  },
  availableGameIds: ["who-am-i"],
  gameCode: { "who-am-i": ["/bundle/who.js"], concentration: ["/bundle/conc.js"] },
  householdId: "h1",
  journalUrls: ["/a/s1.webp", "/api/journal"],
  ...over,
});

describe("offline prep", () => {
  it("requires code first, then deduped art, never journal or unavailable code", () => {
    expect(requiredOfflineUrls(base())).toEqual(["/bundle/who.js", "/a/c1.webp", "/a/c2.webp", "/a/f1.webp"]);
  });

  it("is ready only when all required urls are cached; fingerprint is deterministic", () => {
    const urls = requiredOfflineUrls(base());
    const part = planOfflinePrep(base({ cachedUrls: urls.slice(1) }));
    expect(part.ready).toBe(false);
    expect(part.reason).toBe("needs-download");
    expect(part.toFetch).toEqual([urls[0]!]);
    const full = planOfflinePrep(base({ cachedUrls: [...urls].reverse() }));
    expect(full.ready).toBe(true);
    expect(full.fingerprint).toBe(part.fingerprint);
    expect(planOfflinePrep(base({ householdId: "h2" })).fingerprint).not.toBe(full.fingerprint);
  });

  it("never offers required or journal urls for eviction", () => {
    const plan = planOfflinePrep(base({ cachedUrls: ["/bundle/who.js", "/a/s1.webp", "/api/journal", "/a/old.webp"] }));
    expect(plan.evictCandidates).toEqual(["/a/old.webp"]);
  });

  it("prioritizes code when over budget and is never ready", () => {
    const sizes = { "/bundle/who.js": 50, "/a/c1.webp": 40, "/a/c2.webp": 40, "/a/f1.webp": 10 };
    const plan = planOfflinePrep(base({ sizes, budgetBytes: 100 }));
    expect(plan.reason).toBe("over-budget");
    expect(plan.ready).toBe(false);
    expect(plan.toFetch).toEqual(["/bundle/who.js", "/a/c1.webp", "/a/f1.webp"]);
    expect(plan.missingAfterBudget).toEqual(["/a/c2.webp"]);
    expect(plan.totalBytes).toBe(140);
  });

  it("household change and no games are not ready", () => {
    const urls = requiredOfflineUrls(base());
    expect(planOfflinePrep(base({ cachedUrls: urls, preparedFor: "other" })).reason).toBe("household-changed");
    expect(planOfflinePrep(base({ cachedUrls: urls, preparedFor: "h1" })).ready).toBe(true);
    const none = planOfflinePrep(base({ availableGameIds: [], catalog: {} }));
    expect(none.reason).toBe("no-games");
    expect(none.ready).toBe(false);
  });

  it("reports partial readiness with the exact missing urls (evicted image)", () => {
    const urls = requiredOfflineUrls(base());
    const r = assessOfflineReadiness(base({ cachedUrls: urls.filter((u) => u !== "/a/c2.webp") }));
    expect(r).toEqual({ ready: false, missing: ["/a/c2.webp"], partial: true, reason: "needs-download" });
    expect(assessOfflineReadiness(base()).partial).toBe(false);
  });

  it("fetches only missing urls, survives interruption, then recovers", async () => {
    const urls = requiredOfflineUrls(base());
    const cached = new Set<string>([urls[0]!, urls[1]!]);
    const calls: string[] = [];
    const down = await prepareOfflineGames(base({ cachedUrls: [...cached] }), {
      fetchUrl: async (u) => {
        calls.push(u);
        throw new Error("offline");
      },
    });
    expect(calls).toEqual([urls[2]]);
    expect(down).toMatchObject({ ready: false, fetched: [], reason: "interrupted", missing: [urls[2], urls[3]] });
    const up = await prepareOfflineGames(base({ cachedUrls: [...cached] }), {
      fetchUrl: async (u) => {
        cached.add(u);
        return { ok: true };
      },
    });
    expect(up).toMatchObject({ ready: true, fetched: [urls[2], urls[3]], missing: [], reason: "ready" });
    expect(assessOfflineReadiness(base({ cachedUrls: [...cached] })).ready).toBe(true);
    const bad = await prepareOfflineGames(base(), { fetchUrl: async () => ({ ok: false }) });
    expect(bad.reason).toBe("interrupted");
  });
});

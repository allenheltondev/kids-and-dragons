import { describe, expect, it } from "vitest";
import { assessOfflineReadiness, planOfflinePrep, prepareOfflineGames, requiredOfflineUrls, type OfflinePrepInput } from "./offline-prep";

const base = (over: Partial<OfflinePrepInput> = {}): OfflinePrepInput => ({
  catalog: {
    creatures: [{ id: "a", art: "/a.webp" }],
    settings: [{ id: "s", art: "/s.webp" }],
    friends: [{ id: "f", art: "/f.webp" }],
    buddy: { id: "f", art: "/f.webp" },
    pictures: [{ id: "p", art: null }],
  },
  availableGameIds: ["who-am-i", "concentration"],
  gameCode: { "who-am-i": ["/c/w.js", "/c/shared.js"], concentration: ["/c/shared.js", "/c/k.js"], "hide-and-seek": ["/c/h.js"] },
  householdId: "h1",
  journalUrls: ["/api/journal"],
  ...over,
});

describe("offline prep", () => {
  it("requires deduped code first, then art, never unavailable code or journal", () => {
    expect(requiredOfflineUrls(base({ journalUrls: ["/s.webp"] }))).toEqual(["/c/w.js", "/c/shared.js", "/c/k.js", "/a.webp", "/f.webp"]);
  });

  it("is ready only when every required url is cached; cold reload", () => {
    const urls = requiredOfflineUrls(base());
    const plan = planOfflinePrep(base({ cachedUrls: urls, preparedFor: "h1" }));
    expect(plan.ready).toBe(true);
    expect(plan.reason).toBe("ready");
    expect(planOfflinePrep(base()).fingerprint).toBe(plan.fingerprint);
    expect(planOfflinePrep(base({ householdId: "h2" })).fingerprint).not.toBe(plan.fingerprint);
  });

  it("reports partial cache loss exactly, then recovers online", async () => {
    const urls = requiredOfflineUrls(base());
    const cached = urls.filter((u) => u !== "/a.webp");
    const r = assessOfflineReadiness(base({ cachedUrls: cached }));
    expect(r).toMatchObject({ ready: false, partial: true, missing: ["/a.webp"], reason: "needs-download" });
    const fetchedUrls: string[] = [];
    const out = await prepareOfflineGames(base({ cachedUrls: cached }), { fetchUrl: async (u) => void fetchedUrls.push(u) });
    expect(fetchedUrls).toEqual(["/a.webp"]);
    expect(out).toMatchObject({ ready: true, reason: "ready", missing: [] });
  });

  it("an interrupted download does not throw and is not ready", async () => {
    const out = await prepareOfflineGames(base(), {
      fetchUrl: async (u) => {
        if (u === "/c/k.js") throw new Error("offline");
      },
    });
    expect(out.ready).toBe(false);
    expect(out.reason).toBe("interrupted");
    expect(out.fetched).toEqual(["/c/w.js", "/c/shared.js"]);
    expect(out.missing).toEqual(["/c/k.js", "/a.webp", "/s.webp", "/f.webp"]);
  });

  it("prioritizes code over budget and never reports ready", () => {
    const sizes = { "/c/w.js": 10, "/c/shared.js": 10, "/c/k.js": 10, "/a.webp": 10, "/s.webp": 10, "/f.webp": 10 };
    const plan = planOfflinePrep(base({ sizes, budgetBytes: 35 }));
    expect(plan.toFetch).toEqual(["/c/w.js", "/c/shared.js", "/c/k.js"]);
    expect(plan.missingAfterBudget).toEqual(["/a.webp", "/s.webp", "/f.webp"]);
    expect(plan).toMatchObject({ ready: false, reason: "over-budget", totalBytes: 60 });
  });

  it("never evicts required or journal urls", () => {
    const plan = planOfflinePrep(base({ cachedUrls: ["/c/w.js", "/api/journal", "/old.webp"] }));
    expect(plan.evictCandidates).toEqual(["/old.webp"]);
  });

  it("a household change is not ready", () => {
    const urls = requiredOfflineUrls(base());
    const plan = planOfflinePrep(base({ cachedUrls: urls, preparedFor: "other" }));
    expect(plan).toMatchObject({ ready: false, reason: "household-changed" });
  });

  it("no games", () => {
    expect(planOfflinePrep(base({ availableGameIds: [] }))).toMatchObject({ ready: false, reason: "no-games" });
  });
});

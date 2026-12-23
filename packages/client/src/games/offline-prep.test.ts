import { describe, expect, it } from "vitest";
import {
  assessOfflineReadiness,
  offlinePrepFingerprint,
  planOfflinePrep,
  prepareOfflineGames,
  requiredOfflineUrls,
  type OfflinePrepInput,
} from "./offline-prep";

const catalog = {
  creatures: [
    { id: "c1", name: "Embermoth", art: "/art/embermoth.webp" },
    { id: "c2", name: "Pebble", art: "/art/pebble.webp" },
  ],
  settings: [{ id: "s1", name: "Woods", art: "/art/woods.webp" }],
  friends: [{ id: "f1", name: "Bramble", art: "/art/bramble.webp" }],
  campPieces: [{ id: "p1", name: "Tent", art: "/art/tent.webp" }],
  pictures: [{ id: "c1", name: "Embermoth", art: "/art/embermoth.webp" }],
  buddy: { id: "f1", name: "Bramble", art: "/art/bramble.webp" },
};

const gameCode = {
  "hide-and-seek": ["/code/hide-and-seek.js", "/code/shared.js"],
  concentration: ["/code/concentration.js", "/code/shared.js"],
  "who-am-i": ["/code/who-am-i.js"],
};

const base: OfflinePrepInput = {
  catalog,
  availableGameIds: ["hide-and-seek", "concentration"],
  gameCode,
  householdId: "h1",
};

/** Code of the available games first, then eligible catalog art, deduped. */
const required = [
  "/code/hide-and-seek.js",
  "/code/shared.js",
  "/code/concentration.js",
  "/art/embermoth.webp",
  "/art/pebble.webp",
  "/art/woods.webp",
  "/art/bramble.webp",
  "/art/tent.webp",
];
const code = required.slice(0, 3);
const art = required.slice(3);

/** One game, one code url, two art urls; sizes make the set over a small budget. */
const tiny: OfflinePrepInput = {
  catalog: {
    creatures: [
      { id: "b", name: "B", art: "/art/b.webp" },
      { id: "c", name: "C", art: "/art/c.webp" },
    ],
  },
  availableGameIds: ["g"],
  gameCode: { g: ["/code/a.js"] },
  householdId: "h1",
};
const tinyRequired = ["/code/a.js", "/art/b.webp", "/art/c.webp"];
const tinySizes = { "/code/a.js": 20, "/art/b.webp": 20, "/art/c.webp": 5 };

describe("requiredOfflineUrls (#804)", () => {
  it("lists the available games' lazy code first, then eligible catalog art, deduped", () => {
    expect(requiredOfflineUrls(base)).toEqual(required);
  });
  it("never requires an unavailable game's code or campaign art", () => {
    expect(requiredOfflineUrls(base)).not.toContain("/code/who-am-i.js");
    // a pool outside the six eligible ones (campaign scenes) is never read
    const withCampaign: OfflinePrepInput = {
      ...base,
      catalog: {
        ...catalog,
        scenes: [{ id: "x", name: "X", art: "/campaign/scene.webp" }],
      } as unknown as OfflinePrepInput["catalog"],
    };
    expect(requiredOfflineUrls(withCampaign)).toEqual(required);
  });
  it("never requires journal urls, even when one coincides with art or code", () => {
    const urls = requiredOfflineUrls({
      ...base,
      journalUrls: ["/art/woods.webp", "/code/shared.js", "/journal/page.webp"],
    });
    expect(urls).toEqual(required.filter((u) => u !== "/art/woods.webp" && u !== "/code/shared.js"));
    expect(urls).not.toContain("/journal/page.webp");
  });
  it("tolerates partial and nonsense input field by field", () => {
    expect(requiredOfflineUrls({ catalog: {}, availableGameIds: [], gameCode: {}, householdId: "h1" })).toEqual([]);
    const nonsense = {
      catalog: {
        creatures: [{ id: "c", name: "C", art: null }, { id: "d", name: "D", art: "" }, "not-an-entry"],
        settings: "not-a-list",
        buddy: null,
      },
      availableGameIds: ["g", "g", ""],
      gameCode: { g: ["/code/g.js", "", 42], other: ["/code/other.js"] },
      householdId: "h1",
    } as unknown as OfflinePrepInput;
    expect(requiredOfflineUrls(nonsense)).toEqual(["/code/g.js"]);
  });
});

describe("planOfflinePrep (#804)", () => {
  it("is ready only when every required url is cached", () => {
    const ready = planOfflinePrep({ ...base, cachedUrls: required });
    expect(ready.ready).toBe(true);
    expect(ready.reason).toBe("ready");
    expect(ready.toFetch).toEqual([]);
    expect(ready.missingAfterBudget).toEqual([]);
    const missing = planOfflinePrep({ ...base, cachedUrls: code });
    expect(missing.ready).toBe(false);
    expect(missing.reason).toBe("needs-download");
    expect(missing.toFetch).toEqual(art);
  });
  it("reports no-games when nothing is playable, whatever the cache holds", () => {
    const plan = planOfflinePrep({ ...base, availableGameIds: [], cachedUrls: art });
    expect(plan.reason).toBe("no-games");
    expect(plan.ready).toBe(false);
    expect(plan.requiredUrls).toEqual(art);
    expect(plan.toFetch).toEqual([]);
  });
  it("invalidates the preparation when another household is on record", () => {
    const changed = planOfflinePrep({ ...base, preparedFor: "h2", cachedUrls: required });
    expect(changed.reason).toBe("household-changed");
    expect(changed.ready).toBe(false);
    expect(planOfflinePrep({ ...base, preparedFor: "h1", cachedUrls: required }).reason).toBe("ready");
    expect(planOfflinePrep({ ...base, preparedFor: null, cachedUrls: required }).reason).toBe("ready");
    // household-changed outranks no-games
    expect(planOfflinePrep({ ...base, preparedFor: "h2", availableGameIds: [] }).reason).toBe("household-changed");
  });
  it("prioritizes code over art when over budget and is never ready", () => {
    const plan = planOfflinePrep({ ...tiny, sizes: tinySizes, budgetBytes: 25 });
    expect(plan.requiredUrls).toEqual(tinyRequired);
    expect(plan.totalBytes).toBe(45);
    expect(plan.reason).toBe("over-budget");
    expect(plan.ready).toBe(false);
    expect(plan.toFetch).toEqual(["/code/a.js"]);
    expect(plan.missingAfterBudget).toEqual(["/art/b.webp", "/art/c.webp"]);
    // never ready, even when every byte is already cached
    const cached = planOfflinePrep({ ...tiny, sizes: tinySizes, budgetBytes: 25, cachedUrls: tinyRequired });
    expect(cached.reason).toBe("over-budget");
    expect(cached.ready).toBe(false);
    expect(cached.toFetch).toEqual([]);
    expect(cached.missingAfterBudget).toEqual([]);
    // cached urls consume budget too
    const half = planOfflinePrep({ ...tiny, sizes: tinySizes, budgetBytes: 25, cachedUrls: ["/code/a.js"] });
    expect(half.missingAfterBudget).toEqual(["/art/b.webp", "/art/c.webp"]);
    // a budget that fits the whole set is not over budget
    expect(planOfflinePrep({ ...tiny, sizes: tinySizes, budgetBytes: 45 }).reason).toBe("needs-download");
  });
  it("counts unknown or nonsense sizes as 0", () => {
    const plan = planOfflinePrep({ ...base, sizes: { "/code/shared.js": 12, "/art/tent.webp": -4 } });
    expect(plan.totalBytes).toBe(12);
  });
  it("evicts only cached urls that are neither required nor journal", () => {
    const plan = planOfflinePrep({
      ...base,
      cachedUrls: [...required, "/journal/page.webp", "/old/other.webp", "/art/extra.webp", "/old/other.webp"],
      journalUrls: ["/journal/page.webp"],
    });
    expect(plan.evictCandidates).toEqual(["/old/other.webp", "/art/extra.webp"]);
    expect(plan.evictCandidates).not.toContain("/journal/page.webp");
    for (const url of required) expect(plan.evictCandidates).not.toContain(url);
  });
  it("fingerprints deterministically per household and required set", () => {
    const fp = planOfflinePrep(base).fingerprint;
    expect(fp).toMatch(/^[0-9a-f]{16}$/);
    expect(fp).toBe(offlinePrepFingerprint("h1", required));
    expect(planOfflinePrep(base).fingerprint).toBe(fp);
    // set semantics: order and cache state do not matter
    expect(offlinePrepFingerprint("h1", [...required].reverse())).toBe(fp);
    expect(planOfflinePrep({ ...base, cachedUrls: required }).fingerprint).toBe(fp);
    // household and set do matter
    expect(offlinePrepFingerprint("h2", required)).not.toBe(fp);
    expect(offlinePrepFingerprint("h1", required.slice(1))).not.toBe(fp);
  });
});

describe("assessOfflineReadiness (#804)", () => {
  it("is ready only when the full required set is cached", () => {
    expect(assessOfflineReadiness({ ...base, cachedUrls: required })).toEqual({
      ready: true,
      missing: [],
      reason: "ready",
    });
  });
  it("reports needs-download when nothing is cached", () => {
    expect(assessOfflineReadiness(base)).toEqual({ ready: false, missing: required, reason: "needs-download" });
  });
  it("reports partial with the exact missing list when some urls are cached", () => {
    expect(assessOfflineReadiness({ ...base, cachedUrls: code })).toEqual({
      ready: false,
      missing: art,
      reason: "partial",
    });
  });
  it("names an evicted image exactly, never a blank screen", () => {
    const cached = required.filter((u) => u !== "/art/woods.webp");
    expect(assessOfflineReadiness({ ...base, cachedUrls: cached })).toEqual({
      ready: false,
      missing: ["/art/woods.webp"],
      reason: "partial",
    });
  });
  it("passes the plan's blockers through", () => {
    expect(assessOfflineReadiness({ ...base, preparedFor: "h2", cachedUrls: required })).toEqual({
      ready: false,
      missing: [],
      reason: "household-changed",
    });
    expect(assessOfflineReadiness({ ...base, availableGameIds: [] }).reason).toBe("no-games");
    const over = assessOfflineReadiness({ ...tiny, sizes: tinySizes, budgetBytes: 25 });
    expect(over.reason).toBe("over-budget");
    expect(over.ready).toBe(false);
    expect(over.missing).toEqual(tinyRequired);
  });
});

describe("prepareOfflineGames (#804)", () => {
  it("fetches only the missing urls, in priority order, ready when the set is complete", async () => {
    const calls: string[] = [];
    const result = await prepareOfflineGames({ ...base, cachedUrls: code }, {
      fetchUrl: async (url) => {
        calls.push(url);
      },
    });
    expect(calls).toEqual(art);
    expect(result.fetched).toEqual(art);
    expect(result.missing).toEqual([]);
    expect(result.ready).toBe(true);
    expect(result.reason).toBe("ready");
    expect(result.fingerprint).toBe(planOfflinePrep(base).fingerprint);
  });
  it("fetches nothing when everything is already cached", async () => {
    const calls: string[] = [];
    const result = await prepareOfflineGames({ ...base, cachedUrls: required }, {
      fetchUrl: async (url) => {
        calls.push(url);
      },
    });
    expect(calls).toEqual([]);
    expect(result).toMatchObject({ ready: true, fetched: [], missing: [], reason: "ready" });
  });
  it("never throws on an interrupted download and reports what is still missing", async () => {
    const calls: string[] = [];
    const result = await prepareOfflineGames(base, {
      fetchUrl: async (url) => {
        calls.push(url);
        if (url === "/code/shared.js") throw new Error("connection lost");
      },
    });
    expect(calls).toEqual(["/code/hide-and-seek.js", "/code/shared.js"]);
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("interrupted");
    expect(result.fetched).toEqual(["/code/hide-and-seek.js"]);
    expect(result.missing).toEqual(required.slice(1));
  });
  it("treats a false or { ok: false } answer as an interruption too", async () => {
    for (const answer of [false, { ok: false }] as const) {
      const result = await prepareOfflineGames(base, { fetchUrl: async () => answer });
      expect(result.reason).toBe("interrupted");
      expect(result.ready).toBe(false);
      expect(result.fetched).toEqual([]);
      expect(result.missing).toEqual(required);
    }
  });
  it("recovers online by fetching only what is still missing", async () => {
    const first = await prepareOfflineGames(base, {
      fetchUrl: async (url) => {
        if (url === "/code/shared.js") throw new Error("connection lost");
      },
    });
    expect(first.reason).toBe("interrupted");
    const calls: string[] = [];
    const second = await prepareOfflineGames({ ...base, cachedUrls: first.fetched }, {
      fetchUrl: async (url) => {
        calls.push(url);
      },
    });
    expect(calls).toEqual(required.slice(1));
    expect(second.ready).toBe(true);
    expect(second.reason).toBe("ready");
    expect(second.missing).toEqual([]);
  });
  it("is never ready over budget, fetching only what fits", async () => {
    const calls: string[] = [];
    const result = await prepareOfflineGames({ ...tiny, sizes: tinySizes, budgetBytes: 25 }, {
      fetchUrl: async (url) => {
        calls.push(url);
      },
    });
    expect(calls).toEqual(["/code/a.js"]);
    expect(result.fetched).toEqual(["/code/a.js"]);
    expect(result.missing).toEqual(["/art/b.webp", "/art/c.webp"]);
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("over-budget");
  });
  it("is not ready when no game is available, though eligible art is still prepared", async () => {
    const result = await prepareOfflineGames({ ...base, availableGameIds: [] }, { fetchUrl: async () => {} });
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("no-games");
    expect(result.fetched).toEqual(art);
    expect(result.missing).toEqual([]);
  });
  it("is not ready against another household's record until the caller re-records it", async () => {
    const result = await prepareOfflineGames({ ...base, preparedFor: "h2" }, { fetchUrl: async () => {} });
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("household-changed");
    expect(result.fetched).toEqual(required);
    // the caller records the run for this household; readiness follows
    expect(assessOfflineReadiness({ ...base, preparedFor: "h1", cachedUrls: required })).toEqual({
      ready: true,
      missing: [],
      reason: "ready",
    });
  });
});

describe("offline prep acceptance scenarios (#804)", () => {
  it("prepares eligible art and lazy code within the budget, never a campaign or the journal", async () => {
    const journalUrls = ["/journal/page.webp", "/journal/cover.webp"];
    const calls: string[] = [];
    await prepareOfflineGames({ ...base, journalUrls }, {
      fetchUrl: async (url) => {
        calls.push(url);
      },
    });
    expect(calls).toEqual(required);
    expect(calls).not.toContain("/code/who-am-i.js");
    for (const url of journalUrls) expect(calls).not.toContain(url);
    // storage limits are reused: over budget, only what fits is fetched
    const limited = await prepareOfflineGames({ ...tiny, sizes: tinySizes, budgetBytes: 25 }, {
      fetchUrl: async () => {},
    });
    expect(limited.fetched).toEqual(["/code/a.js"]);
    expect(limited.missing).toEqual(["/art/b.webp", "/art/c.webp"]);
  });

  it("advertises readiness only when playable and recovers from interruption or eviction", async () => {
    const interrupted = await prepareOfflineGames(base, {
      fetchUrl: async (url) => {
        if (url === "/code/shared.js") throw new Error("connection lost");
      },
    });
    const held = interrupted.fetched;
    const partial = assessOfflineReadiness({ ...base, cachedUrls: held });
    expect(partial.ready).toBe(false);
    expect(partial.reason).toBe("partial");
    expect(partial.missing).toEqual(required.filter((u) => !held.includes(u)));
    // an evicted image is named exactly, not a blank screen
    expect(assessOfflineReadiness({ ...base, cachedUrls: required.filter((u) => u !== "/art/tent.webp") })).toEqual({
      ready: false,
      missing: ["/art/tent.webp"],
      reason: "partial",
    });
    // household change and book reset are respected
    expect(assessOfflineReadiness({ ...base, preparedFor: "h2", cachedUrls: required }).reason).toBe(
      "household-changed",
    );
    expect(assessOfflineReadiness({ ...base, preparedFor: null, cachedUrls: [] }).reason).toBe("needs-download");
  });

  it("survives a cold offline reload after preparation, partial cache loss and recovery online", async () => {
    // online preparation fills the cache (a stand-in for the service worker's)
    const store = new Set<string>();
    const prepared = await prepareOfflineGames(base, {
      fetchUrl: async (url) => {
        store.add(url);
      },
    });
    expect(prepared.ready).toBe(true);
    // cold offline reload: no network, only what the cache holds
    expect(assessOfflineReadiness({ ...base, cachedUrls: [...store] })).toEqual({
      ready: true,
      missing: [],
      reason: "ready",
    });
    // partial cache loss: one image evicted
    store.delete("/art/tent.webp");
    expect(assessOfflineReadiness({ ...base, cachedUrls: [...store] })).toEqual({
      ready: false,
      missing: ["/art/tent.webp"],
      reason: "partial",
    });
    // recovery online fetches only the evicted image
    const calls: string[] = [];
    const recovered = await prepareOfflineGames({ ...base, cachedUrls: [...store] }, {
      fetchUrl: async (url) => {
        calls.push(url);
        store.add(url);
      },
    });
    expect(calls).toEqual(["/art/tent.webp"]);
    expect(recovered.ready).toBe(true);
    expect(assessOfflineReadiness({ ...base, cachedUrls: [...store] }).ready).toBe(true);
  });

  it("keeps ordinary journal access working under storage pressure", () => {
    const journalUrls = ["/journal/page.webp", "/journal/cover.webp"];
    const plan = planOfflinePrep({
      ...base,
      journalUrls,
      cachedUrls: [...required, ...journalUrls, "/old/other.webp"],
      sizes: Object.fromEntries(required.map((u) => [u, 100] as const)),
      budgetBytes: 50,
    });
    expect(plan.reason).toBe("over-budget");
    for (const url of journalUrls) {
      expect(plan.requiredUrls).not.toContain(url);
      expect(plan.toFetch).not.toContain(url);
      expect(plan.missingAfterBudget).not.toContain(url);
      expect(plan.evictCandidates).not.toContain(url);
    }
    expect(plan.evictCandidates).toEqual(["/old/other.webp"]);
    for (const url of required) expect(plan.evictCandidates).not.toContain(url);
  });
});

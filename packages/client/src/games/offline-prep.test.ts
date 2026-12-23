/**
 * Offline preparation for Camp Games (#804): the required set, the plan's
 * reasons and budget, readiness with its `partial` state, and a preparation
 * run that is interrupted without throwing.
 */

import { describe, expect, it } from "vitest";
import {
  assessOfflineReadiness,
  offlinePrepFingerprint,
  planOfflinePrep,
  prepareOfflineGames,
  requiredOfflineUrls,
} from "./offline-prep";
import type { OfflinePrepInput } from "./offline-prep";

const catalog = {
  creatures: [
    { id: "creature.mosshorn", name: "Mosshorn", art: "/assets/entities/mosshorn/assembled.png" },
    { id: "creature.embermoth", name: "Embermoth", art: "/assets/entities/embermoth/assembled.png" },
  ],
  settings: [{ id: "place.ashspan", name: "Ashspan Bridge", art: "/assets/places/ashspan.png" }],
  friends: [{ id: "pip", name: "Pip", art: "/assets/cast/pip/assembled.png" }],
  campPieces: [{ id: "shop_striped_awning", name: "Striped awning", art: "/assets/camp/shop_striped_awning.png" }],
  pictures: [
    { id: "creature.mosshorn", name: "Mosshorn", art: "/assets/entities/mosshorn/assembled.png" },
    { id: "pip", name: "Pip", art: "/assets/cast/pip/assembled.png" },
  ],
  buddy: { id: "pip", name: "Pip", art: "/assets/cast/pip/assembled.png" },
};

const gameCode = {
  "hide-and-seek": ["/bundle/hide-and-seek-abc123.js", "/bundle/shared-def456.js"],
  "who-am-i": ["/bundle/who-am-i-789.js", "/bundle/shared-def456.js"],
  concentration: ["/bundle/concentration-000.js"],
};

function input(over: Partial<OfflinePrepInput> = {}): OfflinePrepInput {
  return {
    catalog,
    availableGameIds: ["hide-and-seek", "who-am-i"],
    gameCode,
    householdId: "household-1",
    ...over,
  };
}

describe("requiredOfflineUrls (#804)", () => {
  it("lists available games' lazy code first, deduped, then eligible catalog art", () => {
    const urls = requiredOfflineUrls(input());
    // Code first, in availableGameIds order, the shared chunk once.
    expect(urls.slice(0, 3)).toEqual([
      "/bundle/hide-and-seek-abc123.js",
      "/bundle/shared-def456.js",
      "/bundle/who-am-i-789.js",
    ]);
    // Then art from each eligible pool, deduped (mosshorn and pip appear in two pools each).
    expect(urls.slice(3)).toEqual([
      "/assets/entities/mosshorn/assembled.png",
      "/assets/entities/embermoth/assembled.png",
      "/assets/places/ashspan.png",
      "/assets/cast/pip/assembled.png",
      "/assets/camp/shop_striped_awning.png",
    ]);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("never requires journal urls, unavailable games' code or campaign art", () => {
    const urls = requiredOfflineUrls(
      input({
        availableGameIds: ["hide-and-seek"],
        journalUrls: ["/content/field-guide.json", "/assets/world/realm.png"],
      }),
    );
    expect(urls).not.toContain("/content/field-guide.json");
    expect(urls).not.toContain("/assets/world/realm.png");
    // who-am-i and concentration are not available: their code is not required.
    expect(urls).not.toContain("/bundle/who-am-i-789.js");
    expect(urls).not.toContain("/bundle/concentration-000.js");
    expect(urls).toContain("/bundle/hide-and-seek-abc123.js");
  });

  it("skips entries with no picture and tolerates missing pools", () => {
    const urls = requiredOfflineUrls(
      input({
        catalog: {
          creatures: [{ id: "a", name: "A", art: null }, { id: "b", name: "B", art: "/b.png" }],
          buddy: null,
        },
        availableGameIds: ["hide-and-seek"],
        gameCode: {},
      }),
    );
    expect(urls).toEqual(["/b.png"]);
    expect(requiredOfflineUrls(input({ catalog: {}, gameCode: {} }))).toEqual([]);
  });
});

describe("planOfflinePrep (#804)", () => {
  const allRequired = requiredOfflineUrls(input());

  it("is ready only when every required url is cached", () => {
    const ready = planOfflinePrep(input({ cachedUrls: allRequired }));
    expect(ready.ready).toBe(true);
    expect(ready.reason).toBe("ready");
    expect(ready.toFetch).toEqual([]);

    const missing = planOfflinePrep(input({ cachedUrls: allRequired.slice(1) }));
    expect(missing.ready).toBe(false);
    expect(missing.reason).toBe("needs-download");
    expect(missing.toFetch).toEqual([allRequired[0]]);
  });

  it("reports no-games when nothing is available, and household-changed across households", () => {
    const none = planOfflinePrep(input({ availableGameIds: [] }));
    expect(none.reason).toBe("no-games");
    expect(none.ready).toBe(false);

    const changed = planOfflinePrep(input({ preparedFor: "household-2", cachedUrls: allRequired }));
    expect(changed.reason).toBe("household-changed");
    expect(changed.ready).toBe(false);
    // The same household, or no recorded preparation, is not a change.
    expect(planOfflinePrep(input({ preparedFor: "household-1", cachedUrls: allRequired })).ready).toBe(true);
    expect(planOfflinePrep(input({ cachedUrls: allRequired })).ready).toBe(true);
  });

  it("over budget: code is prioritized, the remainder named, never ready", () => {
    const sizes: Record<string, number> = {};
    for (const url of allRequired) sizes[url] = 100;
    // Budget for the three code urls only.
    const plan = planOfflinePrep(input({ sizes, budgetBytes: 300, cachedUrls: [] }));
    expect(plan.reason).toBe("over-budget");
    expect(plan.ready).toBe(false);
    expect(plan.totalBytes).toBe(allRequired.length * 100);
    // Code first: the three code urls fit, art does not.
    expect(plan.toFetch).toEqual(allRequired.slice(0, 3));
    expect(plan.missingAfterBudget).toEqual(allRequired.slice(3));
    expect(plan.missingAfterBudget.length).toBeGreaterThan(0);
  });

  it("over budget still fetches what fits and is not ready even when all cached", () => {
    const sizes: Record<string, number> = {};
    for (const url of allRequired) sizes[url] = 100;
    const plan = planOfflinePrep(input({ sizes, budgetBytes: 300, cachedUrls: allRequired }));
    expect(plan.reason).toBe("over-budget");
    expect(plan.ready).toBe(false);
    expect(plan.toFetch).toEqual([]); // everything that fits is already cached
    expect(plan.missingAfterBudget).toEqual(allRequired.slice(3));
  });

  it("evictCandidates exclude required and journal urls: the journal survives storage pressure", () => {
    const cachedUrls = [...allRequired, "/assets/old-banner.png", "/content/field-guide.json", "/assets/world/realm.png"];
    const plan = planOfflinePrep(
      input({ cachedUrls, journalUrls: ["/content/field-guide.json", "/assets/world/realm.png"] }),
    );
    expect(plan.evictCandidates).toEqual(["/assets/old-banner.png"]);
    expect(plan.evictCandidates).not.toContain("/content/field-guide.json");
    expect(plan.evictCandidates).not.toContain("/assets/world/realm.png");
    for (const url of allRequired) expect(plan.evictCandidates).not.toContain(url);
  });

  it("fingerprint is deterministic per household and required set", () => {
    const a = planOfflinePrep(input());
    const b = planOfflinePrep(input());
    expect(a.fingerprint).toBe(b.fingerprint);
    // Same set in a different listing order: same fingerprint.
    expect(offlinePrepFingerprint("household-1", [...allRequired].reverse())).toBe(a.fingerprint);
    // A different household or a different set: a different fingerprint.
    expect(planOfflinePrep(input({ householdId: "household-2" })).fingerprint).not.toBe(a.fingerprint);
    expect(
      planOfflinePrep(input({ availableGameIds: ["hide-and-seek"] })).fingerprint,
    ).not.toBe(a.fingerprint);
  });
});

describe("assessOfflineReadiness (#804)", () => {
  const allRequired = requiredOfflineUrls(input());

  it("ready only when every required url is cached", () => {
    expect(assessOfflineReadiness(input({ cachedUrls: allRequired }))).toEqual({
      ready: true,
      missing: [],
      reason: "ready",
    });
  });

  it("partial when some but not all required urls are cached, missing exact", () => {
    // An evicted image or an interrupted preparation: some cached, some not.
    const cachedUrls = allRequired.slice(0, 2);
    const readiness = assessOfflineReadiness(input({ cachedUrls }));
    expect(readiness.ready).toBe(false);
    expect(readiness.reason).toBe("partial");
    expect(readiness.missing).toEqual(allRequired.slice(2));
  });

  it("needs-download when none are cached, and the household/no-games reasons", () => {
    const fresh = assessOfflineReadiness(input({ cachedUrls: [] }));
    expect(fresh.reason).toBe("needs-download");
    expect(fresh.missing).toEqual(allRequired);

    expect(assessOfflineReadiness(input({ availableGameIds: [] })).reason).toBe("no-games");
    const changed = assessOfflineReadiness(input({ preparedFor: "household-2", cachedUrls: allRequired }));
    expect(changed.reason).toBe("household-changed");
    expect(changed.ready).toBe(false);
  });
});

describe("prepareOfflineGames (#804)", () => {
  const allRequired = requiredOfflineUrls(input());

  it("fetches only missing urls, and is ready after the full set is cached", async () => {
    const requested: string[] = [];
    const fetchUrl = async (url: string): Promise<void> => {
      requested.push(url);
    };
    // Half already cached: only the other half is fetched, in priority order.
    const half = allRequired.slice(0, 2);
    const result = await prepareOfflineGames(input({ cachedUrls: half }), { fetchUrl });
    expect(requested).toEqual(allRequired.slice(2));
    expect(result.ready).toBe(true);
    expect(result.reason).toBe("ready");
    expect(result.fetched).toEqual(allRequired.slice(2));
    expect(result.missing).toEqual([]);
    expect(result.fingerprint).toBe(planOfflinePrep(input()).fingerprint);
  });

  it("never throws on interruption: reports fetched, missing and reason interrupted", async () => {
    const fetchUrl = async (url: string): Promise<void> => {
      if (url === allRequired[3]) throw new Error("offline mid-download");
    };
    const result = await prepareOfflineGames(input({ cachedUrls: [] }), { fetchUrl });
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("interrupted");
    expect(result.fetched).toEqual(allRequired.slice(0, 3));
    expect(result.missing).toEqual(allRequired.slice(3));
    expect(typeof result.fingerprint).toBe("string");
  });

  it("treats a fetch that answers false as a failure, and fetches nothing when there is nothing to do", async () => {
    const refused = await prepareOfflineGames(input({ cachedUrls: [] }), {
      fetchUrl: async () => false,
    });
    expect(refused.reason).toBe("interrupted");
    expect(refused.fetched).toEqual([]);
    expect(refused.missing).toEqual(allRequired);

    const requested: string[] = [];
    const done = await prepareOfflineGames(input({ cachedUrls: allRequired }), {
      fetchUrl: async (url: string) => {
        requested.push(url);
      },
    });
    expect(requested).toEqual([]);
    expect(done.ready).toBe(true);
    expect(done.fetched).toEqual([]);
  });

  it("fetches nothing for no-games or household-changed, and only what fits over budget", async () => {
    const requested: string[] = [];
    const fetchUrl = async (url: string): Promise<void> => {
      requested.push(url);
    };

    const none = await prepareOfflineGames(input({ availableGameIds: [] }), { fetchUrl });
    expect(none.reason).toBe("no-games");
    expect(none.fetched).toEqual([]);

    const changed = await prepareOfflineGames(input({ preparedFor: "household-2" }), { fetchUrl });
    expect(changed.reason).toBe("household-changed");
    expect(changed.fetched).toEqual([]);
    expect(requested).toEqual([]);

    const sizes: Record<string, number> = {};
    for (const url of allRequired) sizes[url] = 100;
    requested.length = 0;
    const over = await prepareOfflineGames(input({ sizes, budgetBytes: 300, cachedUrls: [] }), { fetchUrl });
    expect(requested).toEqual(allRequired.slice(0, 3)); // code only, what fits
    expect(over.ready).toBe(false);
    expect(over.reason).toBe("over-budget");
    expect(over.missing).toEqual(allRequired.slice(3));
  });

  it("recovers online after an interrupted run: a second pass fetches the rest", async () => {
    let fail = true;
    const fetchUrl = async (url: string): Promise<void> => {
      if (fail && url === allRequired[2]) throw new Error("signal lost");
    };
    const first = await prepareOfflineGames(input({ cachedUrls: [] }), { fetchUrl });
    expect(first.reason).toBe("interrupted");
    expect(first.ready).toBe(false);

    // Online again: the cache holds what the first run fetched, and the rest comes down.
    fail = false;
    const cachedUrls = [...first.fetched];
    const second = await prepareOfflineGames(input({ cachedUrls }), { fetchUrl });
    expect(second.ready).toBe(true);
    expect(second.reason).toBe("ready");
    expect(second.missing).toEqual([]);
    expect([...first.fetched, ...second.fetched].sort()).toEqual([...allRequired].sort());
  });
});

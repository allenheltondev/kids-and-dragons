/**
 * Offline preparation for Camp Games (#804): the plan, the readiness
 * assessment and the fetch run, against the #802 catalog shape. Cold
 * offline reload after preparation, partial cache loss and recovery online,
 * and the journal surviving storage pressure are all covered here as pure
 * decisions — no worker, no network.
 */

import { describe, expect, it } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  assessOfflineReadiness,
  offlinePrepFingerprint,
  planOfflinePrep,
  prepareOfflineGames,
  requiredOfflineUrls,
  type OfflinePrepInput,
} from "./offline-prep";

const entry = (id: string, art: string | null): CampGameEntry => ({
  id,
  kind: "creature",
  name: id,
  art,
  source: "household",
});

function catalog(overrides: Partial<CampGameCatalog> = {}): CampGameCatalog {
  return {
    heroId: "hero-a",
    crewId: null,
    crewName: "The Otter Crew",
    creatures: [entry("creature.mosshorn", "/assets/entities/mosshorn/assembled.png")],
    characters: [],
    settings: [entry("place.ashspan", "/assets/places/ashspan.png")],
    friends: [entry("pip", "/assets/cast/pip/assembled.png")],
    buddy: entry("fern", "/assets/cast/fern/assembled.png"),
    campPieces: [entry("shop_striped_awning", "/assets/camp/shop_striped_awning.png")],
    visibleCampPieces: [],
    items: [],
    pictures: [
      entry("creature.mosshorn", "/assets/entities/mosshorn/assembled.png"),
      entry("pip", "/assets/cast/pip/assembled.png"),
    ],
    ...overrides,
  };
}

function input(overrides: Partial<OfflinePrepInput> = {}): OfflinePrepInput {
  return {
    catalog: catalog(),
    availableGameIds: ["hide-and-seek", "concentration"],
    gameCode: {
      "hide-and-seek": ["/bundle/hide-and-seek-abc.js"],
      concentration: ["/bundle/concentration-def.js", "/bundle/cards-ghi.js"],
      "who-am-i": ["/bundle/who-am-i-jkl.js"], // not available: never required
    },
    householdId: "h_1",
    ...overrides,
  };
}

const CODE_HIDE = "/bundle/hide-and-seek-abc.js";
const CODE_CONC = "/bundle/concentration-def.js";
const CODE_CARDS = "/bundle/cards-ghi.js";
const ART_MOSSHORN = "/assets/entities/mosshorn/assembled.png";
const ART_ASHSPAN = "/assets/places/ashspan.png";
const ART_PIP = "/assets/cast/pip/assembled.png";
const ART_FERN = "/assets/cast/fern/assembled.png";
const ART_AWNING = "/assets/camp/shop_striped_awning.png";

describe("requiredOfflineUrls (#804)", () => {
  it("lists available games' lazy code first, then eligible catalog art, deduped", () => {
    const urls = requiredOfflineUrls(input());
    // Code first, in available-game order, then art. The mosshorn and pip
    // pictures appear in two pools each and count once.
    expect(urls).toEqual([
      CODE_HIDE,
      CODE_CONC,
      CODE_CARDS,
      ART_MOSSHORN,
      ART_ASHSPAN,
      ART_PIP,
      ART_AWNING,
      ART_FERN,
    ]);
  });

  it("never requires an unavailable game's code, journal urls or campaign art", () => {
    const urls = requiredOfflineUrls(
      input({
        availableGameIds: ["hide-and-seek"],
        journalUrls: ["/journal", "/content/field-guide.json"],
      }),
    );
    expect(urls).not.toContain("/bundle/who-am-i-jkl.js");
    expect(urls).not.toContain("/bundle/concentration-def.js");
    expect(urls).not.toContain("/journal");
    expect(urls).not.toContain("/content/field-guide.json");
    expect(urls).not.toContain("/content/campaigns/gemfall/01.json");
  });

  it("requires nothing when no game is available", () => {
    expect(requiredOfflineUrls(input({ availableGameIds: [] }))).toEqual([]);
  });

  it("skips entries with no picture", () => {
    const urls = requiredOfflineUrls(
      input({ catalog: catalog({ creatures: [entry("creature.noart", null)], pictures: [] }) }),
    );
    expect(urls).not.toContain("null");
    expect(urls.filter((u) => u.startsWith("/assets/"))).toEqual([ART_ASHSPAN, ART_PIP, ART_AWNING, ART_FERN]);
  });
});

describe("planOfflinePrep (#804)", () => {
  it("is ready when every required url is cached", () => {
    const required = requiredOfflineUrls(input());
    const plan = planOfflinePrep(input({ cachedUrls: required }));
    expect(plan.ready).toBe(true);
    expect(plan.reason).toBe("ready");
    expect(plan.toFetch).toEqual([]);
    expect(plan.missingAfterBudget).toEqual([]);
  });

  it("needs-download when required urls are missing, and names them in order", () => {
    const plan = planOfflinePrep(input({ cachedUrls: [CODE_HIDE, ART_MOSSHORN] }));
    expect(plan.ready).toBe(false);
    expect(plan.reason).toBe("needs-download");
    expect(plan.toFetch).toEqual([CODE_CONC, CODE_CARDS, ART_ASHSPAN, ART_PIP, ART_AWNING, ART_FERN]);
  });

  it("is no-games when no game is available, however full the cache", () => {
    const plan = planOfflinePrep(input({ availableGameIds: [], cachedUrls: [CODE_HIDE] }));
    expect(plan.ready).toBe(false);
    expect(plan.reason).toBe("no-games");
  });

  it("is household-changed when the prep was recorded for another household", () => {
    const required = requiredOfflineUrls(input());
    const plan = planOfflinePrep(input({ cachedUrls: required, preparedFor: "h_2" }));
    expect(plan.ready).toBe(false);
    expect(plan.reason).toBe("household-changed");
    // The same household's recorded prep is honoured.
    expect(planOfflinePrep(input({ cachedUrls: required, preparedFor: "h_1" })).ready).toBe(true);
    expect(planOfflinePrep(input({ cachedUrls: required, preparedFor: null })).ready).toBe(true);
  });

  it("is over-budget when the required set exceeds the budget: code first, remainder named, never ready", () => {
    const sizes: Record<string, number> = {
      [CODE_HIDE]: 100,
      [CODE_CONC]: 100,
      [CODE_CARDS]: 100,
      [ART_MOSSHORN]: 50,
      [ART_ASHSPAN]: 50,
      [ART_PIP]: 50,
      [ART_AWNING]: 50,
      [ART_FERN]: 50,
    };
    // 300 of code + 250 of art = 550; a budget of 400 keeps all code and
    // the first two art (mosshorn, ashspan), leaving three art urls out.
    const plan = planOfflinePrep(input({ sizes, budgetBytes: 400, cachedUrls: [] }));
    expect(plan.ready).toBe(false);
    expect(plan.reason).toBe("over-budget");
    expect(plan.totalBytes).toBe(550);
    expect(plan.missingAfterBudget).toEqual([ART_PIP, ART_AWNING, ART_FERN]);
    // Everything cached still does not make an over-budget set ready.
    const all = requiredOfflineUrls(input());
    expect(planOfflinePrep(input({ sizes, budgetBytes: 400, cachedUrls: all })).ready).toBe(false);
    // A budget that fits is not over-budget.
    expect(planOfflinePrep(input({ sizes, budgetBytes: 600, cachedUrls: [] })).reason).toBe("needs-download");
  });

  it("evictCandidates excludes required and journal urls: the book survives storage pressure", () => {
    const plan = planOfflinePrep(
      input({
        cachedUrls: [CODE_HIDE, ART_MOSSHORN, "/assets/old-backdrop.png", "/journal", "/content/field-guide.json"],
        journalUrls: ["/journal", "/content/field-guide.json"],
      }),
    );
    expect(plan.evictCandidates).toEqual(["/assets/old-backdrop.png"]);
    expect(plan.evictCandidates).not.toContain(CODE_HIDE);
    expect(plan.evictCandidates).not.toContain(ART_MOSSHORN);
    expect(plan.evictCandidates).not.toContain("/journal");
    expect(plan.evictCandidates).not.toContain("/content/field-guide.json");
  });

  it("totals the required bytes from sizes, missing sizes counting as zero", () => {
    const plan = planOfflinePrep(input({ sizes: { [CODE_HIDE]: 10, [ART_MOSSHORN]: 20 } }));
    expect(plan.totalBytes).toBe(30);
  });

  it("fingerprints deterministically per household + required set", () => {
    const a = planOfflinePrep(input());
    const b = planOfflinePrep(input());
    expect(a.fingerprint).toBe(b.fingerprint);
    // A different household, or a different required set, fingerprints differently.
    expect(planOfflinePrep(input({ householdId: "h_2" })).fingerprint).not.toBe(a.fingerprint);
    expect(planOfflinePrep(input({ availableGameIds: ["hide-and-seek"] })).fingerprint).not.toBe(a.fingerprint);
    expect(offlinePrepFingerprint("h_1", ["/a", "/b"])).toBe(offlinePrepFingerprint("h_1", ["/a", "/b"]));
    expect(offlinePrepFingerprint("h_1", ["/a", "/b"])).not.toBe(offlinePrepFingerprint("h_1", ["/b", "/a"]));
  });
});

describe("assessOfflineReadiness (#804)", () => {
  it("is ready only when every required url is cached", () => {
    const required = requiredOfflineUrls(input());
    expect(assessOfflineReadiness(input({ cachedUrls: required }))).toEqual({
      ready: true,
      missing: [],
      reason: "ready",
    });
  });

  it("is partial when some but not all required urls are cached (evicted image, interrupted prep)", () => {
    const result = assessOfflineReadiness(input({ cachedUrls: [CODE_HIDE, CODE_CONC, CODE_CARDS, ART_MOSSHORN] }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("partial");
    expect(result.missing).toEqual([ART_ASHSPAN, ART_PIP, ART_AWNING, ART_FERN]);
  });

  it("is needs-download when nothing required is cached, missing exact", () => {
    const result = assessOfflineReadiness(input({ cachedUrls: ["/assets/unrelated.png"] }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("needs-download");
    expect(result.missing).toEqual(requiredOfflineUrls(input()));
  });

  it("recovers from partial cache loss: the missing list is what a re-prep fetches", () => {
    // A cold offline reload after preparation lost one image to eviction.
    const required = requiredOfflineUrls(input());
    const afterEviction = required.filter((u) => u !== ART_PIP);
    const result = assessOfflineReadiness(input({ cachedUrls: afterEviction }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("partial");
    expect(result.missing).toEqual([ART_PIP]);
    // Back online, the readiness turns ready once that one url is cached again.
    expect(assessOfflineReadiness(input({ cachedUrls: required })).ready).toBe(true);
  });

  it("is not ready for another household's prep or no games", () => {
    const required = requiredOfflineUrls(input());
    expect(assessOfflineReadiness(input({ cachedUrls: required, preparedFor: "h_2" })).reason).toBe("household-changed");
    expect(assessOfflineReadiness(input({ availableGameIds: [] })).reason).toBe("no-games");
  });
});

describe("prepareOfflineGames (#804)", () => {
  it("fetches only the missing urls and is ready after the full set is cached", async () => {
    const fetched: string[] = [];
    const result = await prepareOfflineGames(input({ cachedUrls: [CODE_HIDE, ART_MOSSHORN] }), {
      fetchUrl: async (url) => {
        fetched.push(url);
      },
    });
    expect(fetched).toEqual([CODE_CONC, CODE_CARDS, ART_ASHSPAN, ART_PIP, ART_AWNING, ART_FERN]);
    expect(result.ready).toBe(true);
    expect(result.reason).toBe("ready");
    expect(result.missing).toEqual([]);
    expect(result.fetched).toEqual(fetched);
  });

  it("fetches nothing when everything is already cached", async () => {
    const required = requiredOfflineUrls(input());
    let calls = 0;
    const result = await prepareOfflineGames(input({ cachedUrls: required }), {
      fetchUrl: async () => {
        calls += 1;
      },
    });
    expect(calls).toBe(0);
    expect(result.ready).toBe(true);
    expect(result.fetched).toEqual([]);
  });

  it("never throws on interruption: reports what it got and what is still missing", async () => {
    const result = await prepareOfflineGames(input({ cachedUrls: [] }), {
      fetchUrl: async (url) => {
        if (url === CODE_CARDS) throw new Error("signal lost");
      },
    });
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("interrupted");
    expect(result.fetched).toEqual([CODE_HIDE, CODE_CONC]);
    expect(result.missing).toEqual([CODE_CARDS, ART_MOSSHORN, ART_ASHSPAN, ART_PIP, ART_AWNING, ART_FERN]);
  });

  it("a later run carries on from where the interrupted one stopped", async () => {
    // First run: interrupted part-way. Second run: only the rest is fetched.
    const first = await prepareOfflineGames(input({ cachedUrls: [] }), {
      fetchUrl: async (url) => {
        if (url === CODE_CARDS) throw new Error("signal lost");
      },
    });
    expect(first.reason).toBe("interrupted");
    const stillCached = [CODE_HIDE, CODE_CONC, ...first.fetched];
    const fetched: string[] = [];
    const second = await prepareOfflineGames(input({ cachedUrls: [...new Set(stillCached)] }), {
      fetchUrl: async (url) => {
        fetched.push(url);
      },
    });
    expect(fetched).not.toContain(CODE_HIDE);
    expect(fetched).not.toContain(CODE_CONC);
    expect(second.ready).toBe(true);
    expect(second.reason).toBe("ready");
  });

  it("does not fetch for another household's prep, no games, or an over-budget set", async () => {
    let calls = 0;
    const fetchUrl = async (): Promise<void> => {
      calls += 1;
    };
    const sizes = Object.fromEntries(requiredOfflineUrls(input()).map((u) => [u, 100]));
    expect((await prepareOfflineGames(input({ preparedFor: "h_2" }), { fetchUrl })).reason).toBe("household-changed");
    expect((await prepareOfflineGames(input({ availableGameIds: [] }), { fetchUrl })).reason).toBe("no-games");
    expect((await prepareOfflineGames(input({ sizes, budgetBytes: 10 }), { fetchUrl })).reason).toBe("over-budget");
    expect(calls).toBe(0);
  });

  it("reports the same fingerprint as the plan", async () => {
    const plan = planOfflinePrep(input());
    const result = await prepareOfflineGames(input(), { fetchUrl: async () => {} });
    expect(result.fingerprint).toBe(plan.fingerprint);
  });
});

import { describe, expect, it } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  BOARD_SIZES, boardSizes, concentrationPictures, concentrationReduce, dealDeck, newRound,
  type Card, type ConcentrationState,
} from "./concentration";

const entry = (id: string, art: string | null, icon?: string): CampGameEntry => ({
  id, kind: "creature", name: id, art, source: "household", ...(icon ? { icon } : {}),
});
const catalog = (pictures: CampGameEntry[]): CampGameCatalog => ({
  heroId: "h", crewId: null, crewName: null, creatures: [], characters: [], settings: [], friends: [],
  buddy: null, campPieces: [], visibleCampPieces: [], items: [], pictures,
});
const cards = (count: number): Card[] =>
  Array.from({ length: count }, (_, i) => ({ picture: `p${i}`, entry: entry(`p${i}`, `/assets/p${i}.webp`) }));
const flip = (state: ConcentrationState, ...indexes: number[]): ConcentrationState =>
  indexes.reduce((s, index) => concentrationReduce(s, { type: "flip", index }), state);
/** Cards 0,1 are A; 2,3 are B; 4,5 are C. */
const [a, b, c] = cards(3) as [Card, Card, Card];
const board = (): ConcentrationState => newRound([a, a, b, b, c, c]);

describe("Creature Concentration deck (#812)", () => {
  it.each(BOARD_SIZES)("deals exactly two cards of each of %i distinct pictures", (pairs) => {
    const counts = new Map<string, number>();
    for (const card of dealDeck(cards(12), pairs)) counts.set(card.picture, (counts.get(card.picture) ?? 0) + 1);
    expect(counts.size).toBe(pairs);
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
  });

  it("shuffles: another draw of chance deals another order", () => {
    const order = (random: () => number): string => dealDeck(cards(3), 3, random).map((card) => card.picture).join();
    expect(order(() => 0)).not.toBe(order(() => 0.999999));
  });

  it("deals no board from too few pictures, and offers bigger boards only as they are found", () => {
    expect(dealDeck(cards(2), 3)).toEqual([]);
    expect(boardSizes(2)).toEqual([]);
    expect(boardSizes(3)).toEqual([3]);
    expect(boardSizes(7)).toEqual([3, 6]);
    expect(boardSizes(20)).toEqual([3, 6, 8]);
  });

  it("counts pictures a child cannot tell apart once", () => {
    const pictures = concentrationPictures(catalog([
      entry("moth", "/assets/entities/embermoth/portrait.webp"),
      entry("moth-friend", "/assets/entities/embermoth/assembled.png"),
      entry("wolf", "/assets/entities/cinder_wolf/portrait.webp"),
      entry("gem", null, "gem"),
      entry("trinket", null, "trinket"),
      entry("bare", null),
    ]));
    expect(pictures.map((card) => card.entry.id)).toEqual(["moth", "wolf", "gem"]);
  });
});

describe("Creature Concentration turns (#812)", () => {
  it("ignores a second tap on one card", () => {
    const one = flip(board(), 0);
    expect(flip(one, 0, 0, 0)).toBe(one);
    expect(one.matched).toEqual([]);
  });

  it("holds a mismatch for comparing, ignoring extra flips, until it is turned back", () => {
    const comparing = flip(board(), 0, 2);
    expect(comparing.up).toEqual([0, 2]);
    expect(flip(comparing, 1, 3, 4, 0, 2)).toBe(comparing);
    const recovered = concentrationReduce(comparing, { type: "turn-back" });
    expect(recovered.up).toEqual([]);
    expect(flip(recovered, 0, 1).matched).toEqual([0, 1]);
  });

  it("keeps matches, which cannot be flipped again, through to the final pair", () => {
    const two = flip(board(), 0, 1, 2, 3);
    expect(two.matched).toEqual([0, 1, 2, 3]);
    expect(flip(two, 0, 3)).toBe(two);
    expect(concentrationReduce(two, { type: "turn-back" })).toBe(two);
    const done = flip(two, 4, 5);
    expect(done.matched).toHaveLength(done.deck.length);
    expect(done.up).toEqual([]);
  });

  it("ignores a card that is not on the board", () => {
    const start = board();
    expect(flip(start, -1, 6)).toBe(start);
  });
});

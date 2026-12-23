/**
 * What's Missing? scene builder (#810, epic #801): a pure core that makes a
 * fair before and after pair from a copy of the selected crew's camp. It never
 * mutates its input and touches no storage, so it adds no sync work.
 */

export interface CampPieceInput {
  id: string;
  name: string;
  art: string | null;
  spot: string;
  visible?: boolean;
  overlaps?: string[];
}

export type WhatsMissingChangeKind = "removed" | "moved" | "swapped";

export interface WhatsMissingChange {
  kind: WhatsMissingChangeKind;
  pieceIds: string[];
  answerIds: string[];
  fromSpot?: string;
  toSpot?: string;
}

export interface WhatsMissingRound {
  before: CampPieceInput[];
  after: CampPieceInput[];
  changes: WhatsMissingChange[];
  answers: string[];
  difficulty: "easy" | "harder";
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

export interface WhatsMissingOptions {
  difficulty?: "easy" | "harder";
  changeKind?: WhatsMissingChangeKind;
  emptySpots?: string[];
  random?: () => number;
}

const MIN_ELIGIBLE = 3;
const MIN_ELIGIBLE_HARDER = 5;

const copyPiece = (p: CampPieceInput): CampPieceInput => ({
  ...p,
  ...(p.overlaps ? { overlaps: [...p.overlaps] } : {}),
});

function dedupe(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const seen = new Set<string>();
  const out: CampPieceInput[] = [];
  for (const p of pieces) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const all = dedupe(pieces);
  const ids = new Set(all.map((p) => p.id));
  const looks = new Map<string, number>();
  const spots = new Map<string, number>();
  const overlapped = new Set<string>();
  for (const p of all) {
    const key = JSON.stringify([p.name, p.art]);
    looks.set(key, (looks.get(key) ?? 0) + 1);
    spots.set(p.spot, (spots.get(p.spot) ?? 0) + 1);
    for (const o of p.overlaps ?? []) if (o !== p.id && ids.has(o)) {
      overlapped.add(p.id);
      overlapped.add(o);
    }
  }
  return all
    .filter(
      (p) =>
        p.visible !== false &&
        typeof p.art === "string" &&
        p.art !== "" &&
        looks.get(JSON.stringify([p.name, p.art])) === 1 &&
        spots.get(p.spot) === 1 &&
        !overlapped.has(p.id),
    )
    .map(copyPiece);
}

export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingOptions = {},
): WhatsMissingResult {
  const random = options.random ?? Math.random;
  const all = dedupe(pieces);
  const pool = eligibleWhatsMissingPieces(all);
  if (pool.length < MIN_ELIGIBLE) return { ok: false, reason: "too-few-pieces", have: pool.length };

  const take = (): CampPieceInput => {
    const raw = random();
    const r = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
    return pool.splice(Math.floor(r * pool.length), 1)[0]!;
  };

  const before = all.map(copyPiece);
  let after = all.map(copyPiece);
  const changes: WhatsMissingChange[] = [];
  let difficulty: "easy" | "harder" = "easy";

  const remove = (id: string) => {
    after = after.filter((p) => p.id !== id);
    changes.push({ kind: "removed", pieceIds: [id], answerIds: [id] });
  };

  if (options.difficulty === "harder" && pool.length >= MIN_ELIGIBLE_HARDER) {
    difficulty = "harder";
    const kind = options.changeKind ?? "removed";
    const occupied = new Set(all.map((p) => p.spot));
    const toSpot = kind === "moved" ? (options.emptySpots ?? []).find((s) => !occupied.has(s)) : undefined;
    if (kind === "swapped") {
      const a = take();
      const b = take();
      for (const p of after) {
        if (p.id === a.id) p.spot = b.spot;
        else if (p.id === b.id) p.spot = a.spot;
      }
      changes.push({ kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id] });
    } else if (kind === "moved" && toSpot !== undefined) {
      const a = take();
      for (const p of after) if (p.id === a.id) p.spot = toSpot;
      changes.push({ kind: "moved", pieceIds: [a.id], answerIds: [a.id], fromSpot: a.spot, toSpot });
    } else {
      remove(take().id);
      remove(take().id);
    }
  } else {
    remove(take().id);
  }

  const answers = [...new Set(changes.flatMap((c) => c.answerIds))];
  return { ok: true, round: { before, after, changes, answers, difficulty } };
}

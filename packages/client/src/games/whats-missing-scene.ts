/**
 * What's Missing? (#810): pure before/after views of a crew's camp. The input
 * pieces are only read; both views are fresh copies, so the real layout and any
 * edits waiting to sync are never touched and nothing here queues sync work.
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
export type WhatsMissingDifficulty = "easy" | "harder";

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
  difficulty: WhatsMissingDifficulty;
}

export interface WhatsMissingOptions {
  difficulty?: WhatsMissingDifficulty;
  changeKind?: WhatsMissingChangeKind;
  emptySpots?: string[];
  random?: () => number;
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

const MIN_ELIGIBLE = 3;
const MIN_ELIGIBLE_HARDER = 5;

function copyPiece(p: CampPieceInput): CampPieceInput {
  const c: CampPieceInput = { ...p };
  if (p.overlaps) c.overlaps = [...p.overlaps];
  return c;
}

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

function eligibleOf(unique: readonly CampPieceInput[]): CampPieceInput[] {
  const ids = new Set(unique.map((p) => p.id));
  const look = new Map<string, number>();
  const spots = new Map<string, number>();
  const overlapped = new Set<string>();
  for (const p of unique) {
    const k = JSON.stringify([p.name, p.art]);
    look.set(k, (look.get(k) ?? 0) + 1);
    spots.set(p.spot, (spots.get(p.spot) ?? 0) + 1);
    for (const o of p.overlaps ?? []) if (ids.has(o) && o !== p.id) overlapped.add(o);
  }
  return unique.filter((p) => {
    if (p.visible === false) return false;
    if (typeof p.art !== "string" || p.art.trim() === "") return false;
    if (look.get(JSON.stringify([p.name, p.art])) !== 1) return false;
    if (spots.get(p.spot) !== 1) return false;
    if (overlapped.has(p.id)) return false;
    if ((p.overlaps ?? []).some((o) => ids.has(o) && o !== p.id)) return false;
    return true;
  });
}

/** Pieces that are safe to remove, move or swap: visible, distinct, alone and clear. */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  return eligibleOf(dedupe(pieces)).map(copyPiece);
}

function pick<T>(list: T[], random: () => number): T {
  const i = Math.min(list.length - 1, Math.max(0, Math.floor(random() * list.length)));
  return list.splice(i, 1)[0]!;
}

export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingOptions = {},
): WhatsMissingResult {
  const unique = dedupe(pieces);
  const eligible = eligibleOf(unique);
  if (eligible.length < MIN_ELIGIBLE) return { ok: false, reason: "too-few-pieces", have: eligible.length };

  const random = options.random ?? Math.random;
  const pool = [...eligible];
  const harder = options.difficulty === "harder" && eligible.length >= MIN_ELIGIBLE_HARDER;
  const before = unique.map(copyPiece);
  let after = unique.map(copyPiece);
  const changes: WhatsMissingChange[] = [];

  const remove = (ids: string[]) => {
    after = after.filter((p) => !ids.includes(p.id));
  };

  if (!harder) {
    const a = pick(pool, random);
    remove([a.id]);
    changes.push({ kind: "removed", pieceIds: [a.id], answerIds: [a.id] });
  } else {
    const kind = options.changeKind ?? "removed";
    const taken = new Set(unique.map((p) => p.spot));
    const emptySpot = kind === "moved" ? (options.emptySpots ?? []).find((s) => !taken.has(s)) : undefined;
    if (kind === "swapped") {
      const a = pick(pool, random);
      const b = pick(pool, random);
      for (const p of after) {
        if (p.id === a.id) p.spot = b.spot;
        else if (p.id === b.id) p.spot = a.spot;
      }
      changes.push({ kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id], fromSpot: a.spot, toSpot: b.spot });
    } else if (kind === "moved" && emptySpot !== undefined) {
      const a = pick(pool, random);
      for (const p of after) if (p.id === a.id) p.spot = emptySpot;
      changes.push({ kind: "moved", pieceIds: [a.id], answerIds: [a.id], fromSpot: a.spot, toSpot: emptySpot });
    } else {
      const a = pick(pool, random);
      const b = pick(pool, random);
      remove([a.id, b.id]);
      changes.push(
        { kind: "removed", pieceIds: [a.id], answerIds: [a.id] },
        { kind: "removed", pieceIds: [b.id], answerIds: [b.id] },
      );
    }
  }

  const answers = [...new Set(changes.flatMap((c) => c.answerIds))];
  return { ok: true, round: { before, after, changes, answers, difficulty: harder ? "harder" : "easy" } };
}

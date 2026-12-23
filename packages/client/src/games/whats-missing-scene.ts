/**
 * What's Missing? (#810): a pure core that builds "before" and "after" views of
 * a crew's camp. It works on copies only; the real layout and any edits waiting
 * to sync are never touched.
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
const MIN_HARDER = 5;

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
  const look = new Map<string, number>();
  const spots = new Map<string, number>();
  for (const p of all) {
    const k = JSON.stringify([p.name, p.art]);
    look.set(k, (look.get(k) ?? 0) + 1);
    spots.set(p.spot, (spots.get(p.spot) ?? 0) + 1);
  }
  const overlapped = new Set<string>();
  for (const p of all) for (const o of p.overlaps ?? []) if (ids.has(o) && o !== p.id) overlapped.add(o);
  return all
    .filter((p) => {
      if (p.visible === false || !p.art) return false;
      if (look.get(JSON.stringify([p.name, p.art])) !== 1) return false;
      if (spots.get(p.spot) !== 1) return false;
      if (overlapped.has(p.id)) return false;
      if ((p.overlaps ?? []).some((o) => ids.has(o) && o !== p.id)) return false;
      return true;
    })
    .map(copyPiece);
}

export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingOptions = {},
): WhatsMissingResult {
  const random = options.random ?? Math.random;
  const eligible = eligibleWhatsMissingPieces(pieces);
  if (eligible.length < MIN_ELIGIBLE) return { ok: false, reason: "too-few-pieces", have: eligible.length };

  const pool = [...eligible];
  const take = (): CampPieceInput => {
    const i = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
    return pool.splice(i, 1)[0];
  };

  const before = dedupe(pieces).map(copyPiece);
  let after = before.map(copyPiece);
  const changes: WhatsMissingChange[] = [];
  const remove = (id: string) => {
    after = after.filter((p) => p.id !== id);
    changes.push({ kind: "removed", pieceIds: [id], answerIds: [id] });
  };

  let difficulty: "easy" | "harder" = "easy";
  if (options.difficulty === "harder" && eligible.length >= MIN_HARDER) {
    difficulty = "harder";
    const kind = options.changeKind ?? "removed";
    const occupied = new Set(before.map((p) => p.spot));
    const empty = kind === "moved" ? (options.emptySpots ?? []).find((s) => !occupied.has(s)) : undefined;
    if (kind === "moved" && empty !== undefined) {
      const t = take();
      after = after.map((p) => (p.id === t.id ? { ...p, spot: empty } : p));
      changes.push({ kind: "moved", pieceIds: [t.id], answerIds: [t.id], fromSpot: t.spot, toSpot: empty });
    } else if (kind === "swapped") {
      const a = take();
      const b = take();
      after = after.map((p) => (p.id === a.id ? { ...p, spot: b.spot } : p.id === b.id ? { ...p, spot: a.spot } : p));
      changes.push({ kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id], fromSpot: a.spot, toSpot: b.spot });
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

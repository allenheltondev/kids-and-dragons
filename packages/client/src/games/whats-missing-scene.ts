/** What's Missing? fair-change core (#810). Pure copy of camp; never mutates
 * the real layout or queued edits. Catalog/eligibility from #802. */
export interface CampPieceInput {
  id: string; name: string; art: string | null; spot: string;
  visible?: boolean; overlaps?: string[];
}
export interface WhatsMissingChange {
  kind: "removed" | "moved" | "swapped";
  pieceIds: string[]; answerIds: string[];
  fromSpot?: string; toSpot?: string;
}
export interface WhatsMissingRound {
  before: CampPieceInput[]; after: CampPieceInput[];
  changes: WhatsMissingChange[]; answers: string[];
  difficulty: "easy" | "harder";
}
export type WhatsMissingCreate =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const seen = new Set<string>(); const deduped: CampPieceInput[] = [];
  for (const p of pieces ?? []) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id); deduped.push(p);
  }
  const present = new Set(deduped.map((p) => p.id));
  const lookCount = new Map<string, number>(); const spotCount = new Map<string, number>();
  for (const p of deduped) {
    const look = `${p.name}\u0000${p.art ?? ""}`;
    lookCount.set(look, (lookCount.get(look) ?? 0) + 1);
    spotCount.set(p.spot, (spotCount.get(p.spot) ?? 0) + 1);
  }
  return deduped.filter((p) =>
    p.visible !== false && p.art !== null && p.art !== undefined && p.art !== "" &&
    lookCount.get(`${p.name}\u0000${p.art ?? ""}`) === 1 &&
    spotCount.get(p.spot) === 1 &&
    !(p.overlaps ?? []).some((id) => present.has(id)));
}

const copy = (p: CampPieceInput): CampPieceInput => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });

export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: { difficulty?: "easy" | "harder"; changeKind?: "removed" | "moved" | "swapped";
    emptySpots?: string[]; random?: () => number } = {},
): WhatsMissingCreate {
  const seen = new Set<string>(); const before: CampPieceInput[] = [];
  for (const p of pieces ?? []) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id); before.push(copy(p));
  }
  const eligible = eligibleWhatsMissingPieces(before);
  if (eligible.length < 3) return { ok: false, reason: "too-few-pieces", have: eligible.length };
  const random = options.random ?? Math.random;
  const pool = [...eligible];
  const pick = (): CampPieceInput => pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]!;
  const wantHarder = options.difficulty === "harder" && eligible.length >= 5;
  const kind = wantHarder ? (options.changeKind ?? "removed") : "removed";
  const emptySpots = (options.emptySpots ?? []).filter((s) => s && !before.some((p) => p.spot === s));
  let after = before.map(copy); const changes: WhatsMissingChange[] = [];
  if (wantHarder && kind === "moved" && emptySpots.length > 0) {
    const piece = pick(); const toSpot = emptySpots[0]!;
    after = after.map((p) => (p.id === piece.id ? { ...p, spot: toSpot } : p));
    changes.push({ kind: "moved", pieceIds: [piece.id], answerIds: [piece.id], fromSpot: piece.spot, toSpot });
  } else if (wantHarder && kind === "swapped") {
    const a = pick(); const b = pick();
    after = after.map((p) => p.id === a.id ? { ...p, spot: b.spot } : p.id === b.id ? { ...p, spot: a.spot } : p);
    changes.push({ kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id], fromSpot: a.spot, toSpot: b.spot });
  } else {
    const count = wantHarder ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const piece = pick();
      after = after.filter((p) => p.id !== piece.id);
      changes.push({ kind: "removed", pieceIds: [piece.id], answerIds: [piece.id], fromSpot: piece.spot });
    }
  }
  return { ok: true, round: { before, after, changes,
    answers: changes.flatMap((c) => c.answerIds),
    difficulty: wantHarder ? "harder" : "easy" } };
}

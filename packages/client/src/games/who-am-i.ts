/** Who Am I? clue/answer sets (#808). Authored clues only — no runtime
 * text generation, no names in clues, no locked creatures as distractors. */
export interface CatalogEntry { id: string; name: string; art: string | null }
/** Curated clues grounded in Field Guide canon, keyed by creature id. */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": ["I build a protective shell from loose fossil fragments.", "When I outgrow my shell, a younger one moves in."],
  "creature.cinder_wolf": ["Heat glows faintly beneath my ash-dark coat.", "My pack sleeps curled together like one animal."],
  "creature.cloud_whale": ["I am too big to land, and very gentle.", "I follow the same high winds as the drifting islands."],
  "creature.embermoth": ["I flutter around warm hearths in a glowing swarm.", "No moth in my swarm has ever been harmed by the game of swirling."],
  "creature.jackalope": ["I look like a rabbit, but I wear antlers.", "I am quick on my feet across the open fields."],
  "creature.mosshorn": ["Soft moss grows over my broad horns.", "I am a calm grazer of the green places."],
  "creature.river_drake": ["I swim the rivers with a long, scaly tail.", "Splashing in the shallows is my favourite game."],
  "creature.silver_otter": ["My coat shines pale when I slip through the water.", "I love to slide, splash and play in streams."],
  "creature.snowhorn_goat": ["I climb cold, steep places on sure little hooves.", "My horns curl above a thick winter coat."],
  "creature.will_o_wisp": ["I am a small floating light in the dark.", "Travellers follow my glow through marshy places."],
};
export type WhoAmIResult =
  | { ok: true; targetId: string; clues: string[]; choices: CatalogEntry[] }
  | { ok: false; reason: "too-few-finds" | "no-supported-target" | "ambiguous" };
function nameLeaks(clue: string, name: string): boolean {
  const words = name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
  const text = clue.toLowerCase();
  return words.some((w) => text.includes(w));
}
export function buildWhoAmIRound(input: {
  creatures?: CatalogEntry[];
  clues?: Record<string, string[]>;
  random?: () => number;
  choiceCount?: number;
  lockedIds?: string[];
}): WhoAmIResult {
  const cluesById = input.clues ?? WHO_AM_I_CLUES;
  const locked = new Set(input.lockedIds ?? []);
  const seenId = new Set<string>(); const seenArt = new Set<string>();
  const eligible: { entry: CatalogEntry; clues: string[] }[] = [];
  for (const entry of input.creatures ?? []) {
    if (!entry?.id || !entry.art || locked.has(entry.id) || seenId.has(entry.id)) continue;
    seenId.add(entry.id);
    if (seenArt.has(entry.art)) continue; // duplicate art can never be a fair choice
    seenArt.add(entry.art);
    const clues = (cluesById[entry.id] ?? []).filter((c) => c && !nameLeaks(c, entry.name));
    eligible.push({ entry, clues });
  }
  if (eligible.length < 2) return { ok: false, reason: "too-few-finds" };
  const supported = eligible.filter((e) => e.clues.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };
  // Ambiguous: another eligible creature shares every clue of the target.
  const fair = supported.filter((t) => !eligible.some((o) =>
    o.entry.id !== t.entry.id && t.clues.every((c) => o.clues.includes(c))));
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };
  const random = input.random ?? Math.random;
  const pick = <T,>(xs: T[]) => xs[Math.min(xs.length - 1, Math.floor(random() * xs.length))];
  const target = pick(fair)!;
  const wanted = Math.max(2, Math.min(4, Math.floor(input.choiceCount ?? 4)));
  const count = Math.min(wanted, eligible.length);
  const distractors = eligible.filter((e) => e.entry.id !== target.entry.id);
  // Deterministic Fisher-Yates with the injected random.
  const shuffle = <T,>(xs: T[]): T[] => {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(random() * (i + 1)));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const choices = shuffle([target.entry, ...shuffle(distractors).slice(0, count - 1).map((e) => e.entry)]);
  return { ok: true, targetId: target.entry.id, clues: [...target.clues], choices };
}
export function validateWhoAmIClues(
  clues: Record<string, string[]> = WHO_AM_I_CLUES,
  namesById: Record<string, string> = {},
): { ok: boolean; errors: { code: string; creatureId: string }[] } {
  const errors: { code: string; creatureId: string }[] = [];
  for (const [id, list] of Object.entries(clues)) {
    if (!Array.isArray(list) || list.length === 0) errors.push({ code: "no-clues", creatureId: id });
    for (const clue of list ?? []) {
      if (!clue || clue.trim().length < 8) errors.push({ code: "clue-too-short", creatureId: id });
      const name = namesById[id];
      if (name && nameLeaks(clue, name)) errors.push({ code: "name-in-clue", creatureId: id });
    }
  }
  return { ok: errors.length === 0, errors };
}

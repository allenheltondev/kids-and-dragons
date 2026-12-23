/**
 * Who Am I? reveal rounds (#809, epic #801).
 *
 * The pure core of the mystery-creature game: a silhouette above illustrated
 * choices, where each tap of the picture reveals one clue and then more of
 * the picture, and the child guesses at any moment. Pure and offline: no
 * fetch, no writes, no narration, no art lookup. A round plays the same
 * whether or not any picture is cached, and missing art (`art: null`) still
 * plays.
 *
 * The shell supplies everything authored: the round's target, choices and
 * clues, and the Field Guide fact for the target as a plain string. This
 * core looks no fact up and invents none (#808's round and #802's catalog
 * carry only `{id, name, art}`). `startWhoAmIFrom808` adapts the round
 * builder's return value from `who-am-i.ts` (which is unchanged) plus that
 * fact.
 *
 * Rules, all enforced by refusal rather than by throwing:
 *   - A round needs 2 to 4 choices with distinct ids and distinct non-null
 *     art, the target exactly once among them, a non-empty target name and
 *     fact, at least one non-blank clue, and no clue naming the target.
 *   - Start: stage 0, no clue revealed, `pictureReveal: 0`, a neutral mystery
 *     label (no target name, id slug or art path) and no celebration.
 *   - Each reveal tap advances one stage, capped at `clues.length + 1`:
 *     `revealedClues = min(stage, clues.length)` and `pictureReveal` strictly
 *     rises while staying below 1 until the creature is solved.
 *   - A wrong guess is recorded once and play continues (retry, no penalty);
 *     a repeated wrong guess or an unknown id changes nothing.
 *   - A correct guess solves: `phase: "solved"`, `pictureReveal: 1`, the
 *     label names the creature, and the celebration returns its name, art and
 *     Field Guide fact. After solving, guesses and reveals are inert.
 *   - Replay is a fresh `startWhoAmI`; the input round is never mutated.
 */

/** One illustrated choice (or the mystery target) in a round. */
export interface WhoAmIPicture {
  id: string;
  name: string;
  art: string | null;
}

/** A round as the shell authors it: the target with its Field Guide fact. */
export interface WhoAmIRound {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}

/** Where a round stands. All transitions return a new state; none mutate. */
export interface WhoAmIState {
  targetId: string;
  /** Choice ids in the round's dealt order. */
  choiceIds: string[];
  clues: string[];
  /** Reveal taps so far; caps at `clues.length + 1`. */
  revealStage: number;
  /** How many clues are showing: `min(revealStage, clues.length)`. */
  revealedClues: number;
  /** How much of the mystery picture is showing, 0..1; 1 only when solved. */
  pictureReveal: number;
  /** Wrong choice ids guessed so far, each recorded once, in guess order. */
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
  /** The full pictures behind the ids, for labels and the celebration. */
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  /** The clue texts showing now: `clues.slice(0, revealedClues)`. */
  revealedClueTexts: string[];
}

export type WhoAmIStart =
  | { ok: true; state: WhoAmIState }
  | { ok: false; reason: "invalid-round" };

const invalid = (): WhoAmIStart => ({ ok: false, reason: "invalid-round" });

const isBlank = (s: unknown): boolean => typeof s !== "string" || s.trim().length === 0;

/** Lowercase letters and digits only, so punctuation and spacing cannot hide a name. */
const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Whether a clue gives the target away by containing its name. */
function clueNamesTarget(clue: string, targetName: string): boolean {
  const name = normalize(targetName);
  return name.length > 0 && normalize(clue).includes(name);
}

/**
 * How much of the picture a stage shows. Strictly rising per stage and below
 * 1 at every stage (stage `clues.length + 1` is the cap, and it still shows
 * less than the whole creature); solving sets it to 1 outright.
 */
function pictureRevealFor(stage: number, clueCount: number): number {
  return stage / (clueCount + 2);
}

function freshState(round: WhoAmIRound): WhoAmIState {
  const choices = round.choices.map((c) => ({ ...c }));
  const target = { ...round.target };
  return {
    targetId: target.id,
    choiceIds: choices.map((c) => c.id),
    clues: [...round.clues],
    revealStage: 0,
    revealedClues: 0,
    pictureReveal: 0,
    guesses: [],
    solved: false,
    phase: "guessing",
    target,
    choices,
    revealedClueTexts: [],
  };
}

/**
 * Start a round, or refuse `invalid-round` (never throw) when the round is
 * not fair: fewer than 2 or more than 4 choices, duplicate choice ids,
 * duplicate non-null choice art, the target not exactly once in the choices,
 * an empty or blank target name or fact, no clues or a blank clue, or a clue
 * containing the target name (case-insensitive). Missing art still plays.
 * The input round is never mutated.
 */
export function startWhoAmI(round: WhoAmIRound): WhoAmIStart {
  try {
    if (!round || typeof round !== "object") return invalid();
    const { target, choices, clues } = round;
    if (!target || typeof target !== "object") return invalid();
    if (!Array.isArray(choices) || !Array.isArray(clues)) return invalid();
    if (choices.length < 2 || choices.length > 4) return invalid();
    if (isBlank(target.name) || isBlank(target.fact)) return invalid();
    if (clues.length === 0) return invalid();

    const ids = new Set<string>();
    const arts = new Set<string>();
    let targetCount = 0;
    for (const choice of choices) {
      if (!choice || typeof choice !== "object") return invalid();
      if (typeof choice.id !== "string" || choice.id.length === 0) return invalid();
      if (ids.has(choice.id)) return invalid();
      ids.add(choice.id);
      if (choice.art !== null && choice.art !== undefined) {
        if (typeof choice.art !== "string") return invalid();
        if (arts.has(choice.art)) return invalid();
        arts.add(choice.art);
      }
      if (choice.id === target.id) targetCount += 1;
    }
    if (targetCount !== 1) return invalid();

    for (const clue of clues) {
      if (isBlank(clue)) return invalid();
      if (clueNamesTarget(clue as string, target.name as string)) return invalid();
    }

    return { ok: true, state: freshState(round) };
  } catch {
    return invalid();
  }
}

/**
 * Adapt #808's `buildWhoAmIRound` result plus the Field Guide fact for its
 * target (supplied by the caller; this core looks no fact up). Behaves
 * exactly as `startWhoAmI` over the choices entry whose id is
 * `built.targetId` with that fact, preserving choice order and clues and
 * never mutating its inputs. Refuses `invalid-round` (never throws) when
 * `built.ok` is not `true`, the target is absent or duplicated in the
 * choices, or `fact` is empty or blank, and under every `startWhoAmI`
 * refusal.
 */
export function startWhoAmIFrom808(
  built:
    | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
    | { ok: false; reason: string },
  fact: string,
): WhoAmIStart {
  try {
    if (!built || typeof built !== "object" || built.ok !== true) return invalid();
    if (isBlank(fact)) return invalid();
    if (!Array.isArray(built.choices)) return invalid();
    const matches = built.choices.filter(
      (c): c is WhoAmIPicture => !!c && typeof c === "object" && c.id === built.targetId,
    );
    if (matches.length !== 1) return invalid();
    const target = matches[0]!;
    return startWhoAmI({
      target: { ...target, fact },
      choices: built.choices,
      clues: Array.isArray(built.clues) ? built.clues : [],
    });
  } catch {
    return invalid();
  }
}

/**
 * One reveal tap: advance a stage (cap `clues.length + 1`), show
 * `min(stage, clues.length)` clues and strictly more of the picture, which
 * stays below 1 until solved. Inert once solved or at the cap.
 */
export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  const cap = state.clues.length + 1;
  if (state.revealStage >= cap) return state;
  const stage = state.revealStage + 1;
  const revealedClues = Math.min(stage, state.clues.length);
  return {
    ...state,
    revealStage: stage,
    revealedClues,
    pictureReveal: pictureRevealFor(stage, state.clues.length),
    revealedClueTexts: state.clues.slice(0, revealedClues),
  };
}

/**
 * Guess a choice. A wrong guess is recorded once and play continues (retry,
 * no penalty); a repeated wrong guess or an unknown id changes nothing. A
 * correct guess solves the round. Inert once solved.
 */
export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (!state.choiceIds.includes(choiceId)) return state;
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/**
 * The mystery image's accessible label. Neutral until solved — it contains
 * no target name, id slug or art path — then it names the creature.
 */
export function whoAmIMysteryLabel(state: WhoAmIState): string {
  if (state.solved || state.phase === "solved") return `That's the ${state.target.name}!`;
  return "Mystery creature: tap the picture for a clue";
}

/**
 * The celebration after a correct guess: the full creature's name, its art
 * and its Field Guide fact. `null` until the round is solved.
 */
export function whoAmICelebration(
  state: WhoAmIState,
): { name: string; art: string | null; fact: string } | null {
  if (!state.solved && state.phase !== "solved") return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}

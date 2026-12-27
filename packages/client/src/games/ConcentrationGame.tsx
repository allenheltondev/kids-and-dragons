/**
 * Creature Concentration (#812, epic #801): flip and match discovered
 * pictures. The screen over the pure game in concentration.ts, fed only by
 * the spoiler-safe catalog (#802) — a face-down card renders neither its
 * picture nor its name, in the DOM or in its assistive label.
 *
 * Tap-only and forgiving: a mismatch stays up long enough to compare, then
 * turns back on its own (the pending settle is cleaned up on replay, a board
 * change or leaving, so no round action outlives the screen). No typing, no
 * timer that can fail, no penalty, no sound needed, and no writes: play
 * never edits the camp, spends an item or queues anything.
 *
 * The game picker and shared round controls are #803; until that shell
 * lands this screen takes an optional `onExit` and otherwise stands alone.
 *
 * Habitat mode (#813) is an optional harder round matching creatures to their
 * homes (HabitatConcentrationGame.tsx). It is offered only when the finds
 * make a fair board, and classic stays the default. Switching modes always
 * deals afresh.
 */

import { useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  concentrationBoardSizes,
  concentrationCardLabel,
  dealConcentration,
  CONCENTRATION_COMPARE_MS,
  flipConcentration,
  isFaceUp,
  replayConcentration,
  settleConcentration,
  CONCENTRATION_MIN_PAIRS,
  type ConcentrationState,
} from "./concentration";
import { habitatModeAvailable } from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";
import { HabitatConcentrationGame } from "./HabitatConcentrationGame";
import "./ConcentrationGame.css";

/** How long a mismatch stays up to compare before it turns back over. */
export { CONCENTRATION_COMPARE_MS };

export type ConcentrationMode = "classic" | "habitat";

export function ConcentrationGame({
  catalog,
  onExit,
  random = Math.random,
  initialMode = "classic",
  onModeChange,
}: {
  catalog: CampGameCatalog;
  onExit?: () => void;
  /** The mode to open in, when its pairs allow it. */
  initialMode?: ConcentrationMode;
  onModeChange?: (mode: ConcentrationMode) => void;
  /** Injectable for tests; a fresh shuffle every deal and replay. */
  random?: () => number;
}): ReactElement {
  const sizes = useMemo(() => concentrationBoardSizes(catalog.pictures), [catalog.pictures]);
  const [pairs, setPairs] = useState<number>(sizes[0] ?? CONCENTRATION_MIN_PAIRS);
  const [state, setState] = useState<ConcentrationState | null>(() => {
    const deal = dealConcentration(catalog.pictures, sizes[0] ?? CONCENTRATION_MIN_PAIRS, random);
    return deal.ok ? deal.state : null;
  });

  // A mismatch turns back after the compare pause; leaving, replaying or
  // changing board cancels the pending settle with the effect cleanup.
  useEffect(() => {
    if (state?.phase !== "comparing") return;
    const timer = setTimeout(() => setState((now) => (now ? settleConcentration(now) : now)), CONCENTRATION_COMPARE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const relationships = useMemo(() => habitatRelationships(catalog), [catalog]);
  const habitatReady = useMemo(() => habitatModeAvailable(relationships), [relationships]);
  const [chosenMode, setChosenMode] = useState<ConcentrationMode>(initialMode);
  const mode: ConcentrationMode = habitatReady ? chosenMode : "classic";

  const switchMode = (next: ConcentrationMode): void => {
    if (next === mode) return;
    // A round left part way is dropped: coming back starts with every card down.
    const deal = dealConcentration(catalog.pictures, pairs, random);
    setState(deal.ok ? deal.state : null);
    setChosenMode(next);
    onModeChange?.(next);
  };
  const modes = habitatReady ? (
    <div className="concentration__sizes" role="group" aria-label="Game mode">
      {([["classic", "Matching pictures"], ["habitat", "Creature homes"]] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          className="concentration__button"
          aria-pressed={id === mode}
          onClick={() => switchMode(id)}
        >
          {label}
        </button>
      ))}
    </div>
  ) : null;

  if (mode === "habitat") {
    return (
      <section className="concentration" aria-label="Creature Concentration">
        <h2>Creature Concentration</h2>
        {modes}
        <HabitatConcentrationGame relationships={relationships} onExit={onExit} random={random} />
      </section>
    );
  }

  if (!state) {
    return (
      <section className="concentration" aria-label="Creature Concentration">
        <h2>Creature Concentration</h2>
        {modes}
        <p>Find a few more friends and creatures on your adventures, then come back and play.</p>
        {onExit ? (
          <button type="button" className="concentration__button" onClick={onExit}>Back to camp</button>
        ) : null}
      </section>
    );
  }

  const start = (nextPairs: number): void => {
    const deal = dealConcentration(catalog.pictures, nextPairs, random);
    if (!deal.ok) return;
    setPairs(nextPairs);
    setState(deal.state);
  };
  const replay = (): void => {
    const deal = replayConcentration(catalog.pictures, state, random);
    if (deal.ok) setState(deal.state);
  };
  const columns = state.cards.length <= 6 ? 3 : 4;
  const status =
    state.phase === "won"
      ? "You found every pair!"
      : state.phase === "comparing"
        ? "Those two are different. Have a good look!"
        : `${state.matched.length} of ${state.cards.length / 2} pairs found.`;

  return (
    <section className="concentration" aria-label="Creature Concentration">
      <h2>Creature Concentration</h2>
      {modes}
      <p role="status" aria-live="polite">{status}</p>
      {sizes.length > 1 ? (
        <div className="concentration__sizes" role="group" aria-label="Board size">
          {sizes.map((size) => (
            <button
              key={size}
              type="button"
              className="concentration__button"
              aria-pressed={size === pairs}
              onClick={() => start(size)}
            >
              {size * 2} cards
            </button>
          ))}
        </div>
      ) : null}
      <div
        className="concentration__board"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {state.cards.map((card, index) => {
          const up = isFaceUp(state, index);
          return (
            <button
              key={card.key}
              type="button"
              className={`concentration__card${up ? " concentration__card--up" : ""}`}
              aria-label={concentrationCardLabel(state, index)}
              aria-pressed={up}
              onClick={() => setState((now) => (now ? flipConcentration(now, index) : now))}
            >
              {up ? (
                <>
                  {card.picture.art ? <img src={card.picture.art} alt="" /> : <span aria-hidden="true">{card.picture.icon}</span>}
                  <span className="concentration__name">{card.picture.name}</span>
                </>
              ) : (
                <span className="concentration__back" aria-hidden="true">?</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="concentration__controls">
        <button type="button" className="concentration__button" onClick={replay}>
          {state.phase === "won" ? "Play again" : "Shuffle and start over"}
        </button>
        {onExit ? (
          <button type="button" className="concentration__button" onClick={onExit}>Back to camp</button>
        ) : null}
      </div>
    </section>
  );
}

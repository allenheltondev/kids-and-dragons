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
 * When the household's discoveries hold enough creature-and-home pairs, a mode
 * control offers the harder matching of #813 (HabitatConcentrationGame).
 * Switching either way deals a fresh board.
 */

import { useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  concentrationBoardSizes,
  concentrationCardLabel,
  dealConcentration,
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
export const CONCENTRATION_COMPARE_MS = 1400;

export function ConcentrationGame({
  catalog,
  onExit,
  random = Math.random,
}: {
  catalog: CampGameCatalog;
  onExit?: () => void;
  /** Injectable for tests; a fresh shuffle every deal and replay. */
  random?: () => number;
}): ReactElement {
  const sizes = useMemo(() => concentrationBoardSizes(catalog.pictures), [catalog.pictures]);
  const [pairs, setPairs] = useState<number>(sizes[0] ?? CONCENTRATION_MIN_PAIRS);
  const [state, setState] = useState<ConcentrationState | null>(() => {
    const deal = dealConcentration(catalog.pictures, sizes[0] ?? CONCENTRATION_MIN_PAIRS, random);
    return deal.ok ? deal.state : null;
  });

  const [mode, setMode] = useState<"pictures" | "homes">("pictures");
  const relationships = useMemo(() => habitatRelationships(catalog), [catalog]);
  const homesReady = habitatModeAvailable(relationships);

  // A mismatch turns back after the compare pause; leaving, replaying or
  // changing board cancels the pending settle with the effect cleanup.
  useEffect(() => {
    if (state?.phase !== "comparing") return;
    const timer = setTimeout(() => setState((now) => (now ? settleConcentration(now) : now)), CONCENTRATION_COMPARE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const switchMode = (next: "pictures" | "homes"): void => {
    if (next === mode) return;
    setMode(next);
    // The classic board is dealt afresh too: a half-played round never comes back.
    const deal = dealConcentration(catalog.pictures, pairs, random);
    setState(deal.ok ? deal.state : null);
  };
  const modePicker = homesReady ? (
    <div className="concentration__sizes" role="group" aria-label="Game mode">
      {(["pictures", "homes"] as const).map((option) => (
        <button
          key={option}
          type="button"
          className="concentration__button"
          aria-pressed={option === mode}
          onClick={() => switchMode(option)}
        >
          {option === "pictures" ? "Same pictures" : "Creature homes"}
        </button>
      ))}
    </div>
  ) : null;

  if (mode === "homes" && homesReady) {
    return (
      <HabitatConcentrationGame
        relationships={relationships}
        modePicker={modePicker}
        compareMs={CONCENTRATION_COMPARE_MS}
        onExit={onExit}
        random={random}
      />
    );
  }

  if (!state) {
    return (
      <section className="concentration" aria-label="Creature Concentration">
        <h2>Creature Concentration</h2>
        {modePicker}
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
      {modePicker}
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

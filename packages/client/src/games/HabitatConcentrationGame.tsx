/**
 * Habitat Concentration's screen (#813): the harder mode inside Creature
 * Concentration. The rule is shown as a picture before any card is dealt, and
 * each match says why the two belong together. Face-down cards render neither
 * picture nor name. Leaving or switching mode unmounts this screen, so a
 * half-played board and its pending turn-back go with it.
 */

import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatCardLabel,
  habitatMatchExplanation,
  isHabitatFaceUp,
  settleHabitatConcentration,
  HABITAT_RULE,
  type HabitatConcentrationState,
} from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";

/** The rule as a picture: a creature card, an arrow, a home card. No real creature or place. */
function RulePicture(): ReactElement {
  return (
    <div className="concentration__rule" role="img" aria-label="A creature card goes with a home card">
      <span className="concentration__example">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="6" cy="10" r="2.2" />
          <circle cx="10" cy="6" r="2.2" />
          <circle cx="14" cy="6" r="2.2" />
          <circle cx="18" cy="10" r="2.2" />
          <path d="M12 11c3 0 6 4.5 5 7s-3 1-5 1-4 1.5-5-1 2-7 5-7Z" />
        </svg>
        <span>Creature</span>
      </span>
      <span className="concentration__arrow" aria-hidden="true">→</span>
      <span className="concentration__example">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 2 12h3v9h5v-6h4v6h5v-9h3Z" />
        </svg>
        <span>Home</span>
      </span>
    </div>
  );
}

export function HabitatConcentrationGame({
  catalog,
  compareMs,
  onExit,
  random,
}: {
  catalog: CampGameCatalog;
  /** How long a mismatch stays up, shared with the classic game. */
  compareMs: number;
  onExit: (() => void) | undefined;
  random: () => number;
}): ReactElement | null {
  const [state, setState] = useState<HabitatConcentrationState | null>(null);

  useEffect(() => {
    if (state?.phase !== "comparing") return;
    const timer = setTimeout(() => setState((now) => (now ? settleHabitatConcentration(now) : now)), compareMs);
    return () => clearTimeout(timer);
  }, [state, compareMs]);

  const deal = (): void => {
    const layout = (board: HabitatConcentrationState): string => board.cards.map((card) => card.key).join("\n");
    const next = (): HabitatConcentrationState | null => {
      const dealt = dealHabitatConcentration(habitatRelationships(catalog, random), { random });
      return dealt.ok ? dealt.state : null;
    };
    let board = next();
    // Never the board just memorised, when a few tries can avoid it.
    for (let attempt = 0; attempt < 8 && state && board && layout(board) === layout(state); attempt++) board = next();
    if (board) setState(board);
  };

  const back = onExit ? (
    <button type="button" className="concentration__button" onClick={onExit}>Back to camp</button>
  ) : null;

  if (!state) {
    return (
      <>
        <RulePicture />
        <p>{HABITAT_RULE}</p>
        <div className="concentration__controls">
          <button type="button" className="concentration__button" onClick={deal}>Start matching</button>
          {back}
        </div>
      </>
    );
  }

  // Newest first: the latest match is read out above the board.
  const found = [...state.matched].reverse();
  const latest = state.phase === "comparing" ? undefined : found[0];
  const status =
    state.phase === "comparing"
      ? "That creature and home do not go together. Have a good look!"
      : latest
        ? `${state.phase === "won" ? "You found every home!" : "A match!"} ${habitatMatchExplanation(state, latest)}`
        : state.rule;
  const earlier = found.filter((pairId) => pairId !== latest);

  return (
    <>
      <p role="status" aria-live="polite">{status}</p>
      <div className="concentration__board" style={{ gridTemplateColumns: `repeat(${state.cards.length <= 4 ? 2 : 3}, minmax(0, 1fr))` }}>
        {state.cards.map((card, index) => {
          const up = isHabitatFaceUp(state, index);
          return (
            <button
              key={card.key}
              type="button"
              className={`concentration__card${up ? " concentration__card--up" : ""}`}
              aria-label={habitatCardLabel(state, index)}
              aria-pressed={up}
              onClick={() => setState((now) => (now ? flipHabitatConcentration(now, index) : now))}
            >
              {up ? (
                <>
                  <img src={card.picture.art!} alt="" />
                  <span className="concentration__name">{card.picture.name}</span>
                </>
              ) : (
                <span className="concentration__back" aria-hidden="true">?</span>
              )}
            </button>
          );
        })}
      </div>
      {earlier.length > 0 ? (
        <ul className="concentration__matches" aria-label="Earlier matches">
          {earlier.map((pairId) => (
            <li key={pairId}>{habitatMatchExplanation(state, pairId)}</li>
          ))}
        </ul>
      ) : null}
      <div className="concentration__controls">
        <button type="button" className="concentration__button" onClick={deal}>
          {state.phase === "won" ? "Play again" : "Shuffle and start over"}
        </button>
        {back}
      </div>
    </>
  );
}

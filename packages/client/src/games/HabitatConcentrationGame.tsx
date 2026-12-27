/**
 * The screen for Creature Concentration's habitat mode (#813), over the pure
 * game in habitat-concentration.ts. The rule is shown as a picture before any
 * card is dealt face down, and each match says why the two belong together.
 * Face-down cards leak no name or picture, as in the classic game.
 */

import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { CONCENTRATION_COMPARE_MS } from "./concentration";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  settleHabitatConcentration,
  HABITAT_RULE,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";

const SIDE_NAMES = { creature: "Creature", habitat: "Home" } as const;

export function HabitatConcentrationGame({
  relationships,
  onExit,
  random = Math.random,
}: {
  relationships: readonly HabitatRelationship[];
  onExit?: () => void;
  random?: () => number;
}): ReactElement | null {
  const deal = (): HabitatConcentrationState | null => {
    const dealt = dealHabitatConcentration(relationships, { random });
    return dealt.ok ? dealt.state : null;
  };
  const [started, setStarted] = useState(false);
  const [state, setState] = useState<HabitatConcentrationState | null>(deal);

  // Cleanup cancels the pending settle on replay, a mode switch or leaving.
  useEffect(() => {
    if (state?.phase !== "comparing") return;
    const timer = setTimeout(
      () => setState((now) => (now ? settleHabitatConcentration(now) : now)),
      CONCENTRATION_COMPARE_MS,
    );
    return () => clearTimeout(timer);
  }, [state]);

  if (!state) return null;

  const exit = onExit ? (
    <button type="button" className="concentration__button" onClick={onExit}>Back to camp</button>
  ) : null;

  if (!started) {
    return (
      <div className="concentration__rule">
        <div className="concentration__example" aria-hidden="true">
          <span className="concentration__example-card">
            <span className="concentration__example-picture">🐾</span>
            {SIDE_NAMES.creature}
          </span>
          <span className="concentration__example-link">➜</span>
          <span className="concentration__example-card">
            <span className="concentration__example-picture">🏡</span>
            {SIDE_NAMES.habitat}
          </span>
        </div>
        <p>{HABITAT_RULE}</p>
        <div className="concentration__controls">
          <button type="button" className="concentration__button" onClick={() => setStarted(true)}>Let&apos;s play</button>
          {exit}
        </div>
      </div>
    );
  }

  const columns = state.cards.length <= 4 ? 2 : 3;
  const status =
    state.phase === "won"
      ? "Every creature found its home!"
      : state.phase === "comparing"
        ? "Those two don't go together. Have a good look!"
        : `${state.matched.length} of ${state.cards.length / 2} homes found.`;

  return (
    <>
      <p>{state.rule}</p>
      <p role="status" aria-live="polite">{status}</p>
      <div className="concentration__board" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {state.cards.map((card, index) => {
          const matched = state.matched.includes(card.pairId);
          const up = matched || state.faceUp.includes(index);
          const side = SIDE_NAMES[card.side];
          const label = !up
            ? `Face-down card ${index + 1}`
            : `${card.picture.name}, ${side.toLowerCase()}${matched ? ", matched" : ""}`;
          return (
            <button
              key={card.key}
              type="button"
              className={`concentration__card${up ? " concentration__card--up" : ""}`}
              aria-label={label}
              aria-pressed={up}
              onClick={() => setState((now) => (now ? flipHabitatConcentration(now, index) : now))}
            >
              {up ? (
                <>
                  <img src={card.picture.art ?? undefined} alt="" />
                  <span className="concentration__name">{card.picture.name}</span>
                  <span className="concentration__side">{side}</span>
                </>
              ) : (
                <span className="concentration__back" aria-hidden="true">?</span>
              )}
            </button>
          );
        })}
      </div>
      {/* Newest first, so the pair just found is explained right under the board. */}
      <ul className="concentration__explanations" aria-label="Why they match" aria-live="polite">
        {[...state.matched].reverse().map((pairId) => (
          <li key={pairId}>{habitatMatchExplanation(state, pairId)}</li>
        ))}
      </ul>
      <div className="concentration__controls">
        <button type="button" className="concentration__button" onClick={() => setState(deal())}>
          {state.phase === "won" ? "Play again" : "Shuffle and start over"}
        </button>
        {exit}
      </div>
    </>
  );
}

/**
 * Creature homes, the harder mode of Creature Concentration (#813): the screen
 * over the pure game in habitat-concentration.ts. A picture of the rule comes
 * first, then the board; each match says in a short line why the two belong
 * together. As tap-only, forgiving and write-free as the classic mode.
 */

import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { Icon } from "../screens/icons";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatCardLabel,
  habitatMatchExplanation,
  isHabitatFaceUp,
  replayHabitatConcentration,
  settleHabitatConcentration,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";

/** The rule as a picture: a creature card goes with a home card. Generic glyphs, so it gives no answer away. */
function RulePicture(): ReactElement {
  return (
    <div className="concentration__rule" role="img" aria-label="A creature goes with its home">
      <span className="concentration__example">
        <Icon name="wing" size="2.5rem" />
        <span>Creature</span>
      </span>
      <Icon name="forward" size="1.5rem" />
      <span className="concentration__example">
        <Icon name="map" size="2.5rem" />
        <span>Its home</span>
      </span>
    </div>
  );
}

export function HabitatConcentrationGame({
  relationships,
  modePicker,
  compareMs,
  onExit,
  random = Math.random,
}: {
  /** Must hold enough unambiguous pairs (`habitatModeAvailable`). */
  relationships: readonly HabitatRelationship[];
  /** The control that goes back to the classic mode. */
  modePicker: ReactElement | null;
  /** How long a mismatch stays up. */
  compareMs: number;
  onExit?: () => void;
  random?: () => number;
}): ReactElement | null {
  const [state, setState] = useState<HabitatConcentrationState | null>(() => {
    const deal = dealHabitatConcentration(relationships, { random });
    return deal.ok ? deal.state : null;
  });
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (state?.phase !== "comparing") return;
    const timer = setTimeout(() => setState((now) => (now ? settleHabitatConcentration(now) : now)), compareMs);
    return () => clearTimeout(timer);
  }, [state, compareMs]);

  if (!state) return null;

  const replay = (): void => {
    const deal = replayHabitatConcentration(relationships, state, random);
    if (deal.ok) setState(deal.state);
  };
  const status =
    state.phase === "won"
      ? "You found every home!"
      : state.phase === "comparing"
        ? "Those two don't go together. Have a good look!"
        : `${state.matched.length} of ${state.cards.length / 2} homes found.`;
  const columns = state.cards.length <= 4 ? 2 : 3;
  const exit = onExit ? (
    <button type="button" className="concentration__button" onClick={onExit}>Back to camp</button>
  ) : null;

  return (
    <section className="concentration" aria-label="Creature Concentration">
      <h2>Creature Concentration</h2>
      {modePicker}
      {!started ? (
        <>
          <RulePicture />
          <p>{state.rule}</p>
          <div className="concentration__controls">
            <button type="button" className="concentration__button" onClick={() => setStarted(true)}>Start matching</button>
            {exit}
          </div>
        </>
      ) : (
        <>
          <p role="status" aria-live="polite">{status}</p>
          <div className="concentration__board" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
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
                      <img src={card.picture.art ?? undefined} alt="" />
                      <span className="concentration__name">{card.picture.name}</span>
                    </>
                  ) : (
                    <span className="concentration__back" aria-hidden="true">?</span>
                  )}
                </button>
              );
            })}
          </div>
          {/* Newest first, so the line for the match just made is nearest the board. */}
          <ul className="concentration__matches" aria-live="polite" aria-label="Why they go together">
            {[...state.matched].reverse().map((pairId) => (
              <li key={pairId}>{habitatMatchExplanation(state, pairId)}</li>
            ))}
          </ul>
          <div className="concentration__controls">
            <button type="button" className="concentration__button" onClick={replay}>
              {state.phase === "won" ? "Play again" : "Shuffle and start over"}
            </button>
            {exit}
          </div>
        </>
      )}
    </section>
  );
}

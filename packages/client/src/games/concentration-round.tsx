/**
 * The Creature Concentration round (#812, epic #801): the #803 shell's
 * `render` for the concentration game, built on the pure core in
 * `concentration.ts`.
 *
 * The board is dealt from the spoiler-safe catalog's pictures, small first
 * and growing as discoveries allow (up to `CONCENTRATION_MAX_PAIRS` pairs).
 * A compared mismatch stays face up for `CONCENTRATION_MISMATCH_MS` so a
 * child can look at both pictures before they turn back over; the pending
 * timer is cleaned up by the effect when the shell remounts the round on
 * replay or exit, so it never outlives the round. Matched pairs stay visible
 * with a check marker, and every card's assistive label comes from
 * `concentrationCardLabel`, which never names a face-down picture. The board
 * is a fixed-column grid that fits a phone (see `concentration-round.css`).
 *
 * Nothing here writes: the round state lives in this component and dies with
 * it.
 */

import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { Icon } from "../screens/icons";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameRoundProps } from "./camp-games-shell";
import {
  concentrationAwaitingSettlement,
  concentrationCardFaceUp,
  concentrationCardLabel,
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
} from "./concentration";
import type { ConcentrationState } from "./concentration";
import "./concentration-round.css";

/** How long a compared mismatch stays face up for the child to compare. */
export const CONCENTRATION_MISMATCH_MS = 2400;

/** The largest board dealt, however many pictures the catalog holds. */
export const CONCENTRATION_MAX_PAIRS = 6;

/** Board size for a catalog: small first, larger as discoveries allow. */
export function concentrationPairsFor(catalog: CampGameCatalog): number {
  return Math.min(CONCENTRATION_MAX_PAIRS, Math.max(2, catalog.pictures.length));
}

/** Columns that keep the whole board on one phone screen without scrolling. */
function boardColumns(cardCount: number): number {
  if (cardCount <= 4) return 2;
  if (cardCount <= 6) return 3;
  return 4;
}

export function ConcentrationRound({
  catalog,
  random,
}: CampGameRoundProps & { random?: () => number }): ReactElement {
  const [state, setState] = useState<ConcentrationState | null>(() => {
    const deal = dealConcentration(catalog.pictures, concentrationPairsFor(catalog), random);
    return deal.ok ? deal.state : null;
  });

  // A compared mismatch turns back over after the comparison window. The
  // cleanup clears the pending timer when the round unmounts (replay, exit,
  // a crew change), so no timer outlives its round.
  useEffect(() => {
    if (!state || !concentrationAwaitingSettlement(state)) return;
    const timer = setTimeout(() => {
      setState((current) => (current ? settleConcentration(current) : current));
    }, CONCENTRATION_MISMATCH_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (!state) {
    // The catalog could not fill the board after all: say so in kid-friendly
    // words, naming nothing undiscovered.
    return (
      <p className="concentration__note" role="status">
        Find a few more pictures on your adventures, then come back and play.
      </p>
    );
  }

  // Item pictures carry an icon instead of art; the card itself only holds
  // id, name and art, so the icon is looked up from the catalog by id.
  const icons = new Map(catalog.pictures.map((picture) => [picture.id, picture.icon]));
  const complete = concentrationComplete(state);

  return (
    <div className="concentration">
      <ul
        className="concentration__board"
        data-columns={boardColumns(state.cards.length)}
        data-testid="concentration-board"
      >
        {state.cards.map((card, index) => {
          const up = concentrationCardFaceUp(state, index);
          const matched = state.matched.includes(card.picture.id);
          const icon = icons.get(card.picture.id);
          const classes = ["concentration__card", "kad-tap", "kad-focusable"];
          if (up) classes.push("concentration__card--up");
          if (matched) classes.push("concentration__card--matched");
          return (
            <li key={card.key} className="concentration__cell">
              <button
                type="button"
                className={classes.join(" ")}
                aria-label={concentrationCardLabel(state, index)}
                onClick={() => setState((current) => (current ? flipConcentration(current, index) : current))}
              >
                {up ? (
                  <>
                    {card.picture.art ? (
                      <img className="concentration__picture" src={card.picture.art} alt="" draggable={false} />
                    ) : icon ? (
                      <Icon name={icon} size="2.5em" />
                    ) : (
                      <span className="concentration__name">{card.picture.name}</span>
                    )}
                    {matched ? (
                      <span className="concentration__matched-mark">
                        <Icon name="check" size="1em" />
                      </span>
                    ) : null}
                  </>
                ) : (
                  // The card back: a pattern, never the picture or its name.
                  <span className="concentration__back" aria-hidden="true" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {complete ? (
        <p className="concentration__done" role="status">
          You found every pair! Tap Play again for a new shuffle.
        </p>
      ) : null}
    </div>
  );
}

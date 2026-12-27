/**
 * A round of Creature Concentration (#812) inside the Camp Games shell (#803),
 * dealt from the spoiler-safe catalog's pictures (#802).
 *
 * The deck is dealt once, when the round mounts, so a catalog that changes
 * mid-round never reshuffles the cards under a child's finger. "Play again" is
 * the shell's: it remounts the round, which deals a new shuffle. A mismatch
 * stays up until the child turns it back, with no timer to race. A face-down
 * card draws nothing of its picture, so neither the page nor a screen reader
 * can say what it is.
 */

import { useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon } from "../screens/icons";
import type { CampGameRoundProps } from "./camp-games-shell";
import {
  dealConcentration,
  distinctPictures,
  flipConcentration,
  isConcentrationComplete,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";
import "./concentration-round.css";

/** Board sizes in pairs, smallest first; a larger one is offered once there are pictures for it. */
const BOARD_PAIRS = [3, 4, 6, 8] as const;
const SMALLEST = BOARD_PAIRS[0];

/** The size last chosen, for the life of the page, so "Play again" keeps it. */
let chosenPairs: number = SMALLEST;

export function ConcentrationRound({ catalog }: CampGameRoundProps): ReactElement {
  const have = distinctPictures(catalog.pictures).length;
  const sizes = BOARD_PAIRS.filter((size) => size <= have);
  const [pairs, setPairs] = useState<number>(() =>
    Math.max(SMALLEST, ...sizes.filter((size) => size <= chosenPairs)),
  );
  const [deal, setDeal] = useState(() => dealConcentration(catalog.pictures, pairs));
  const board = useRef<HTMLUListElement>(null);

  if (!deal.ok) {
    return (
      <div className="concentration">
        <p className="concentration__status">Find a few more pictures on your adventures, then come back and play.</p>
      </div>
    );
  }

  const { state } = deal;
  // From the latest state, not the one drawn, so taps landing together cannot both count as first.
  const update = (change: (s: ConcentrationState) => ConcentrationState): void =>
    setDeal((d) => (d.ok ? { ok: true, state: change(d.state) } : d));
  const resize = (size: number): void => {
    if (size === pairs) return;
    chosenPairs = size;
    setPairs(size);
    setDeal(dealConcentration(catalog.pictures, size));
  };
  const turnBack = (): void => {
    // The button goes away; keep a keyboard's place on the board.
    board.current?.querySelectorAll("button")[state.faceUp[0] ?? 0]?.focus();
    update(settleConcentration);
  };

  const mismatch = state.faceUp.length === 2;
  const status = isConcentrationComplete(state)
    ? "You found every pair! Tap Play again for a new shuffle."
    : mismatch
      ? "Not a match. Look at both, then turn them back."
      : state.faceUp.length === 1
        ? "Now find its partner."
        : state.matched.length > 0
          ? `Pairs found: ${state.matched.length} of ${state.cards.length / 2}. Turn over two more cards.`
          : "Turn over two cards.";
  const columns = state.cards.length > 6 ? 4 : 3;
  const boardStyle = {
    "--concentration-columns": columns,
    "--concentration-rows": Math.ceil(state.cards.length / columns),
  } as CSSProperties;

  return (
    <div className="concentration">
      {sizes.length > 1 ? (
        <div className="concentration__sizes" role="radiogroup" aria-label="Board size">
          {sizes.map((size) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={size === pairs}
              className={`concentration__size kad-tap kad-focusable${size === pairs ? " is-on" : ""}`}
              onClick={() => resize(size)}
            >
              {`${size} pairs`}
            </button>
          ))}
        </div>
      ) : null}

      <div className="concentration__bar">
        <p className="concentration__status" role="status">{status}</p>
        {mismatch ? (
          <button type="button" className="concentration__turn-back kad-tap kad-focusable" onClick={turnBack}>
            Turn them back
          </button>
        ) : null}
      </div>

      <ul ref={board} className="concentration__board" style={boardStyle} aria-label="Cards">
        {state.cards.map((card, index) => {
          const matched = state.matched.includes(card.picture.id);
          const up = matched || state.faceUp.includes(index);
          const place = `Card ${index + 1}`;
          return (
            <li key={card.key}>
              <button
                type="button"
                className={`concentration__card kad-focusable${up ? " is-up" : ""}${matched ? " is-matched" : ""}`}
                aria-label={up ? `${place}, ${card.picture.name}${matched ? ", matched" : ""}` : `${place}, face down`}
                aria-disabled={up || mismatch}
                onClick={() => update((s) => flipConcentration(s, index))}
              >
                {up ? (
                  <Face picture={card.picture} matched={matched} />
                ) : (
                  <span className="concentration__back" aria-hidden="true">?</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A face-up card: its picture (or item icon), its name, and a check once matched. */
function Face({ picture, matched }: { picture: ConcentrationPicture; matched: boolean }): ReactElement {
  // A picture that will not load (offline) leaves the name to match by.
  const [broken, setBroken] = useState(false);
  return (
    <span className="concentration__face" aria-hidden="true">
      <span className="concentration__picture">
        {picture.art ? (
          broken ? null : <img src={picture.art} alt="" draggable={false} onError={() => setBroken(true)} />
        ) : picture.icon ? (
          <Icon name={picture.icon} size="2.2em" />
        ) : null}
      </span>
      <span className="concentration__name">{picture.name}</span>
      {matched ? <Icon name="check" className="concentration__check" /> : null}
    </span>
  );
}

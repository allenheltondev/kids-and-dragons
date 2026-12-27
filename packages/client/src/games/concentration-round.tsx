/**
 * A round of Creature Concentration (#812): the board over the pure core in
 * concentration.ts. A face-down card says only where it is, so neither the
 * screen nor an assistive label gives a picture away. A mismatch waits for
 * the child to turn it back: no timer.
 */

import { useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon, hasIcon } from "../screens/icons";
import { fitArt } from "../world/art-paths";
import {
  concentrationComplete,
  concentrationSizes,
  dealConcentration,
  distinctPictures,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";
import "./concentration-round.css";

/** Columns for a board of this many pairs, so every size fits a phone held upright. */
const COLUMNS: Record<number, number> = { 3: 3, 6: 3, 8: 4 };

/** A face-up card's picture; its name stands in when there is no picture to draw. */
function CardFace({ picture }: { picture: ConcentrationPicture }): ReactElement {
  const [broken, setBroken] = useState(false);
  if (picture.art && !broken) {
    return <img className="concentration__art" src={fitArt(picture.art)} alt="" draggable={false} onError={() => setBroken(true)} />;
  }
  if (!picture.art && picture.icon && hasIcon(picture.icon)) {
    return <Icon name={picture.icon} size="70%" />;
  }
  return <span className="concentration__name">{picture.name}</span>;
}

function message(state: ConcentrationState): string {
  if (concentrationComplete(state)) return "You found all the pairs! Tap Play again to shuffle.";
  const [first, second] = state.faceUp.map((index) => state.cards[index]!.picture.name);
  if (second !== undefined) return `${first} and ${second} are different. Take a good look, then turn them back.`;
  if (first !== undefined) return `You turned over ${first}. Pick one more card.`;
  const found = state.cards.find((card) => card.picture.id === state.matched.at(-1));
  return found ? `${found.picture.name}: you found the pair!` : "Turn over two cards to find a match.";
}

export function ConcentrationRound({
  pictures,
  boardSize,
}: {
  pictures: readonly ConcentrationPicture[];
  /** The board size in pairs the child last picked, kept across Play again. */
  boardSize?: { current: number | null };
}): ReactElement {
  const sizes = concentrationSizes(distinctPictures(pictures).length);
  const deal = (pairs: number) => ({ pairs, result: dealConcentration(pictures, pairs) });
  const [board, setBoard] = useState(() => {
    const kept = boardSize?.current;
    // Too few for any size still deals the smallest, for its refusal.
    return deal(kept != null && sizes.includes(kept) ? kept : (sizes[0] ?? 3));
  });
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!board.result.ok) {
    return <p className="concentration__status">Find a few more pictures on your adventures, then come back and play.</p>;
  }
  const { state } = board.result;

  // Each move reads the state the last one left, so taps faster than a redraw cannot slip past the rules.
  const move = (next: (current: ConcentrationState) => ConcentrationState): void =>
    setBoard((current) =>
      current.result.ok ? { ...current, result: { ok: true, state: next(current.result.state) } } : current,
    );

  const pick = (pairs: number): void => {
    if (pairs === board.pairs) return;
    if (boardSize) boardSize.current = pairs;
    setBoard(deal(pairs));
  };

  const columns = COLUMNS[board.pairs] ?? 4;
  return (
    <div className="concentration">
      {sizes.length > 1 ? (
        <div className="concentration__sizes" role="group" aria-label="Board size">
          {sizes.map((pairs) => (
            <button
              key={pairs}
              type="button"
              className="concentration__button kad-tap kad-focusable"
              aria-pressed={pairs === board.pairs}
              onClick={() => pick(pairs)}
            >
              {`${pairs * 2} cards`}
            </button>
          ))}
        </div>
      ) : null}
      <ol
        className="concentration__board"
        aria-label="Cards"
        style={{ "--columns": columns, "--rows": Math.ceil(state.cards.length / columns) } as CSSProperties}
      >
        {state.cards.map((card, index) => {
          const matched = state.matched.includes(card.picture.id);
          const up = matched || state.faceUp.includes(index);
          const shows = up ? `${card.picture.name}${matched ? ", matched" : ""}` : "face down";
          return (
            <li key={card.key}>
              <button
                ref={(element) => { cardRefs.current[index] = element; }}
                type="button"
                className="concentration__card kad-focusable"
                data-face={matched ? "matched" : up ? "up" : "down"}
                aria-label={`Card ${index + 1}, ${shows}`}
                aria-disabled={up}
                onClick={() => move((current) => flipConcentration(current, index))}
              >
                {up ? <CardFace picture={card.picture} /> : <span aria-hidden="true">?</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="concentration__status" role="status">{message(state)}</p>
      {/* Its room is always kept, so the board never jumps under a finger. */}
      <div className="concentration__after">
        {state.faceUp.length === 2 ? (
          <button
            type="button"
            className="concentration__button kad-tap kad-focusable"
            onClick={() => {
              // The button leaves with the mismatch: keep a keyboard on the board.
              cardRefs.current[state.faceUp[0]!]?.focus();
              move(settleConcentration);
            }}
          >
            Turn them back
          </button>
        ) : null}
      </div>
    </div>
  );
}

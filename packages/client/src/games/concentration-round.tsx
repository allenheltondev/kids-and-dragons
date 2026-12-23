/** Creature Concentration round (#812): the board over the pure core. */
import { useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import {
  awaitingSettle, cardLabel, dealConcentration, flipConcentration, isComplete, isRevealed, settleConcentration,
  type ConcentrationState,
} from "./concentration";

/** Pairs per board, smallest first; larger boards are offered when enough pictures are known. */
export const BOARD_SIZES: readonly number[] = [3, 4, 6, 8];
const SETTLE_MS = 2500;

export function ConcentrationRound({ catalog, round }: { catalog: CampGameCatalog; round: number }): ReactElement {
  const sizes = BOARD_SIZES.filter((n) => n <= catalog.pictures.length);
  const [pairs, setPairs] = useState(sizes[0] ?? BOARD_SIZES[0]!);
  const dealt = useMemo(() => {
    // `round` re-deals on replay.
    void round;
    return dealConcentration(catalog.pictures, pairs);
  }, [catalog.pictures, pairs, round]);
  const [state, setState] = useState<ConcentrationState | null>(dealt.ok ? dealt.state : null);
  useEffect(() => { setState(dealt.ok ? dealt.state : null); }, [dealt]);

  const comparing = state ? awaitingSettle(state) : false;
  // Leave a mismatch up for a moment, then turn it back; the cleanup stops the timer on unmount.
  useEffect(() => {
    if (!comparing) return undefined;
    const timer = setTimeout(() => { setState((s) => (s ? settleConcentration(s) : s)); }, SETTLE_MS);
    return () => { clearTimeout(timer); };
  }, [comparing]);

  if (!dealt.ok || !state) {
    return <p className="camp-games__reason">Find a few more pictures on your adventures, then come back and play.</p>;
  }
  const cols = state.cards.length <= 6 ? 3 : 4;
  return (
    <div className="concentration">
      {sizes.length > 1 ? (
        <div className="concentration__sizes" role="group" aria-label="Board size">
          {sizes.map((n) => (
            <button
              key={n}
              type="button"
              className="camp-games__button kad-tap kad-focusable"
              aria-pressed={n === pairs}
              onClick={() => { setPairs(n); }}
            >
              {`${String(n)} pairs`}
            </button>
          ))}
        </div>
      ) : null}
      <div className="concentration__board" style={{ ["--concentration-cols" as string]: cols }}>
        {state.cards.map((card, i) => {
          const revealed = isRevealed(state, i);
          const matched = state.matched.includes(card.picture.id);
          const art = card.picture.art;
          return (
            <button
              key={card.key}
              type="button"
              className="concentration__card camp-games__button kad-focusable"
              data-state={matched ? "matched" : revealed ? "up" : "down"}
              aria-label={cardLabel(state, i)}
              aria-disabled={matched || revealed || comparing ? true : undefined}
              onClick={() => { setState((s) => (s ? flipConcentration(s, i) : s)); }}
            >
              {revealed ? (
                art ? <img src={art} alt="" aria-hidden="true" /> : <span aria-hidden="true">{card.picture.name}</span>
              ) : <span aria-hidden="true">?</span>}
            </button>
          );
        })}
      </div>
      {comparing ? (
        <button type="button" className="camp-games__button kad-tap kad-focusable"
          onClick={() => { setState((s) => (s ? settleConcentration(s) : s)); }}>
          Turn them back over
        </button>
      ) : null}
      {isComplete(state) ? <p role="status">You matched them all! Tap Play again to go again.</p> : null}
    </div>
  );
}

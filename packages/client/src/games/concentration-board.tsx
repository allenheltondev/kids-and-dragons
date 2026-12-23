import "./concentration.css";
import { useEffect, useState } from "react";
import {
  awaitingSettle,
  concentrationCardLabel,
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
  type ConcentrationPictureInput,
  type ConcentrationState,
} from "./concentration";

export function ConcentrationBoard({
  pictures,
  pairs,
  compareMs = 1400,
}: {
  pictures: readonly ConcentrationPictureInput[];
  pairs: number;
  compareMs?: number;
}) {
  const [state, setState] = useState<ConcentrationState | null>(() => {
    const d = dealConcentration(pictures, pairs);
    return d.ok ? d.state : null;
  });
  const waiting = state ? awaitingSettle(state) : false;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setState((s) => (s ? settleConcentration(s) : s)), compareMs);
    return () => clearTimeout(t);
  }, [waiting, compareMs]);
  if (!state) return <p className="concentration__note">Discover more pictures to play.</p>;
  const replay = () => {
    const d = dealConcentration(pictures, pairs);
    if (d.ok) setState(d.state);
  };
  return (
    <div className="concentration">
      <ul className="concentration__board" style={{ ["--concentration-cols" as string]: Math.ceil(Math.sqrt(state.cards.length)) }}>
        {state.cards.map((card, i) => {
          const shown = state.faceUp.includes(i) || state.matched.includes(card.picture.id);
          return (
            <li key={card.key}>
              <button
                type="button"
                className="concentration__card"
                data-shown={shown}
                aria-label={concentrationCardLabel(state, i)}
                aria-disabled={waiting || shown}
                onClick={() => setState((s) => (s ? flipConcentration(s, i) : s))}
              >
                {shown ? (
                  card.picture.art ? <img src={card.picture.art} alt="" /> : <span aria-hidden="true">{card.picture.icon ?? card.picture.name}</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {concentrationComplete(state) ? (
        <button type="button" className="concentration__replay" onClick={replay}>Play again</button>
      ) : null}
    </div>
  );
}

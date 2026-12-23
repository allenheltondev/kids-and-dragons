/**
 * Games in Camp (#803, epic #801): a Games button on the camp page, the
 * picker with four illustrated choices, and the shared round controls. The
 * camp itself shows whenever no game is open, so normal camp editing is never
 * blocked outside play. State is the pure shell in games/game-picker.ts.
 */
import { useEffect, useMemo, useReducer, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "../games/camp-game-catalog";
import { declaredFinished, gameAvailability, gameShellReduce, initialGameShell } from "../games/game-picker";
import type { CampGameDeclaration, CampGameId } from "../games/game-picker";
import { loadFieldGuide } from "./content";
import "./CampGames.css";

/** Games that have landed. Empty until each game's issue adds its declaration. */
export const CAMP_GAME_DECLARATIONS: CampGameDeclaration[] = [];

export interface CampGamesProps {
  journal: JournalResponse;
  heroId: string | null;
  crewId: string | null;
  /** The normal camp page, shown whenever no game is open. */
  children: ReactNode;
  declarations?: readonly CampGameDeclaration[];
  production?: boolean;
}

export default function CampGames({
  journal,
  heroId,
  crewId,
  children,
  declarations = CAMP_GAME_DECLARATIONS,
  production = import.meta.env.PROD,
}: CampGamesProps): ReactElement {
  const [shell, dispatch] = useReducer(gameShellReduce, { heroId, crewId }, initialGameShell);
  const [guide, setGuide] = useState<FieldGuide | null>(null);
  const open = shell.screen !== "camp";
  // The guide is only read once a child opens Games, so the camp itself fetches nothing new.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    loadFieldGuide().then((g) => live && setGuide(g), () => undefined);
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    dispatch({ type: "crew-changed", context: { heroId, crewId } });
  }, [heroId, crewId]);

  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const games = useMemo(() => {
    const catalog = campGameCatalog(journal, { ...(heroId ? { heroId } : {}), crewId, fieldGuide: guide });
    return gameAvailability(catalog, {
      finished: declaredFinished(declarations),
      production,
      offline,
      downloaded: guide ? {} : Object.fromEntries(declarations.map((d) => [d.id, false])),
    });
  }, [journal, heroId, crewId, guide, declarations, production, offline]);

  // The running round: start it, and stop it whenever the round ends.
  const playing = shell.screen === "playing" ? shell.gameId : null;
  useEffect(() => {
    if (!playing) return undefined;
    const stop = declarations.find((d) => d.id === playing)?.start({ heroId, crewId }, shell.round);
    return typeof stop === "function" ? stop : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, shell.round]);

  if (shell.screen === "camp") {
    return (
      <>
        {games.length > 0 || !production ? (
          <div className="camp-games__bar">
            <button type="button" className="camp-games__open kad-tap kad-focusable" onClick={() => dispatch({ type: "open-picker" })}>
              Games
            </button>
          </div>
        ) : null}
        {children}
      </>
    );
  }

  const current = games.find((g) => g.id === shell.gameId);
  return (
    <section className="camp-games" aria-labelledby="camp-games-title" data-testid="camp-games">
      <header className="camp-games__head">
        <button type="button" className="camp-games__back kad-tap kad-focusable" onClick={() => dispatch({ type: "back" })}>
          {shell.screen === "playing" ? "Back to games" : "Back to camp"}
        </button>
        <h2 id="camp-games-title" className="camp-games__title">
          {current && shell.screen === "playing" ? current.title : "Games"}
        </h2>
      </header>
      {shell.message ? (
        <p className="camp-games__message" role="status">
          {shell.message}
        </p>
      ) : null}
      {shell.screen === "picker" ? (
        games.length === 0 ? (
          <p className="camp-games__message">New games are coming to camp soon!</p>
        ) : (
          <ul className="camp-games__list">
            {games.map((game) => (
              <li key={game.id} className="camp-games__item">
                <button
                  type="button"
                  className={`camp-games__card kad-tap kad-focusable${game.available ? "" : " camp-games__card--off"}`}
                  aria-label={game.available ? `Play ${game.title}` : `${game.title}. ${game.message}`}
                  onClick={() => dispatch({ type: "start", gameId: game.id as CampGameId, availability: games })}
                  data-game={game.id}
                >
                  <img className="camp-games__art" src={game.art} alt="" loading="lazy" />
                  <span className="camp-games__name">{game.title}</span>
                  <span className="camp-games__blurb">{game.available ? game.blurb : game.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="camp-games__round" data-round={shell.round}>
          <div className="camp-games__controls">
            <button type="button" className="camp-games__ctl kad-tap kad-focusable" onClick={() => dispatch({ type: "replay" })}>
              Play again
            </button>
            <button type="button" className="camp-games__ctl kad-tap kad-focusable" onClick={() => dispatch({ type: "exit" })}>
              Back to camp
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

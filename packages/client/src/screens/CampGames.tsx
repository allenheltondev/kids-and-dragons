/**
 * Games, in Camp (#803, epic #801): a button that opens the picker, four
 * illustrated choices, and the shared round controls. Everything outside play
 * (the kit, the crew's camp) stays on the page; only the Games panel changes.
 */

import { useEffect, useMemo, useReducer, useState } from "react";
import type { ReactElement } from "react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "../games/camp-game-catalog";
import { gameAvailability, gameShellReduce, initialGameShell } from "../games/game-picker";
import { loadFieldGuide } from "./content";
import { Icon } from "./icons";
import "./CampGames.css";

/** No game is finished yet; each one lands by being listed here. */
const FINISHED: readonly string[] = [];

export function CampGames({ journal, heroId, crewId }: { journal: JournalResponse; heroId: string; crewId: string | null }): ReactElement {
  const [shell, dispatch] = useReducer(gameShellReduce, { heroId, crewId }, initialGameShell);
  const [guide, setGuide] = useState<FieldGuide | null>(null);
  const [offline, setOffline] = useState(typeof navigator !== "undefined" && navigator.onLine === false);

  const open = shell.screen !== "camp";
  // Nothing is fetched until a child opens Games.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadFieldGuide().then((g) => live && setGuide(g)).catch(() => undefined);
    const toggle = (): void => setOffline(navigator.onLine === false);
    window.addEventListener("online", toggle);
    window.addEventListener("offline", toggle);
    return () => {
      live = false;
      window.removeEventListener("online", toggle);
      window.removeEventListener("offline", toggle);
    };
  }, [open]);

  // The hero or crew changed under us: the shell ends any round and keeps the new context.
  useEffect(() => {
    dispatch({ type: "crew-changed", context: { heroId, crewId } });
  }, [heroId, crewId]);

  const games = useMemo(() => {
    const catalog = campGameCatalog(journal, { heroId, crewId, fieldGuide: guide });
    return gameAvailability(catalog, { finished: FINISHED, production: import.meta.env.PROD, offline });
  }, [journal, heroId, crewId, guide, offline]);

  if (shell.screen === "camp") {
    if (games.length === 0) return <></>;
    return (
      <section className="camp-games" aria-label="Games" data-testid="camp-games">
        <button type="button" className="camp-games__open kad-tap kad-focusable" onClick={() => dispatch({ type: "open-picker" })}>
          <Icon name="star" />
          <span>Games</span>
        </button>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-labelledby="camp-games-title" data-testid="camp-games">
      <header className="camp-games__head">
        <h3 className="camp-games__title" id="camp-games-title">Games</h3>
        <button type="button" className="camp-games__close kad-tap kad-focusable" onClick={() => dispatch({ type: "exit" })}>
          Back to camp
        </button>
      </header>
      {shell.message ? <p className="camp-games__message" role="status">{shell.message}</p> : null}
      {shell.screen === "picker" ? (
        <ul className="camp-games__list">
          {games.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                className={`camp-games__card kad-tap kad-focusable${game.available ? "" : " is-away"}`}
                aria-label={game.available ? `Play ${game.title}` : `${game.title}: ${game.message}`}
                onClick={() => dispatch({ type: "start", gameId: game.id, availability: games })}
              >
                <img className="camp-games__art" src={game.art} alt="" aria-hidden="true" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                <span className="camp-games__name">{game.title}</span>
                <span className="camp-games__blurb">{game.available ? game.blurb : game.message}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="camp-games__round" data-round={shell.round}>
          <p>{games.find((g) => g.id === shell.gameId)?.title}</p>
          <button type="button" className="camp-games__again kad-tap kad-focusable" onClick={() => dispatch({ type: "replay" })}>
            Play again
          </button>
          <button type="button" className="camp-games__back kad-tap kad-focusable" onClick={() => dispatch({ type: "back" })}>
            Pick another game
          </button>
        </div>
      )}
    </section>
  );
}

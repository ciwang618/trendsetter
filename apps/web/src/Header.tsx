import { DEMO, type Curve } from "@trendsetter/core";
import type { ReactNode } from "react";
import { archiveDate } from "./api";
import { COPY } from "./copy";
import { categoryText, longDate } from "./format";
import type { Game } from "./game/reducer";
import { useTheme } from "./theme";
import { Wordmark } from "./title/Wordmark";

interface Props {
  game: Game | null;
  yesterday: Curve | null | undefined;
  /** Screens without a game (the archive list) put their own small text here. */
  children?: ReactNode;
}

export function Header({ game, yesterday, children }: Props) {
  const [theme, toggle] = useTheme();
  const other = theme === "dark" ? "light" : "dark";
  return (
    <header className="top grid">
      <h1 className="mark">
        <Wordmark curve={yesterday} />
      </h1>
      {game && (
        <>
          {game.puzzle.date === DEMO ? (
            <p className="a">
              {COPY.demo}
              <br />
              <span className="dim">{COPY.demoLine}</span>
              <br />
              <a className="link" href="/">
                {COPY.today}
              </a>
            </p>
          ) : (
            <p className="a">
              no. {game.puzzle.number}
              <br />
              <span className="dim">{longDate(game.puzzle.date)}</span>
              {archiveDate && (
                <>
                  <br />
                  <span className="dim">{COPY.fromArchive}</span>
                </>
              )}
            </p>
          )}
          <Clue game={game} />
        </>
      )}
      {!game && children}
      <p className="c">
        {!children && (
          <>
            <a className="link" href="/archive">
              {COPY.archive}
            </a>
            <br />
          </>
        )}
        <button type="button" onClick={toggle} aria-label={`switch to ${other} theme`}>
          {other}
        </button>
      </p>
    </header>
  );
}

function Clue({ game }: { game: Game }) {
  if (game.lookalikes && game.answer) {
    return (
      // Hidden on phones, where the end screen's stats need the room the curve would lose.
      <div className="b similar">
        <p>{COPY.alsoShaped}</p>
        <ol className="alikes">
          {game.lookalikes.map((l, i) => (
            <li key={l.title} className={i ? "dim" : undefined}>
              <span className="num">{l.score}</span>&ensp;{l.title}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (!game.category) {
    return (
      <p className="b">
        {COPY.rules}
        <br />
        <span className="dim">{COPY.categoryLater}</span>
      </p>
    );
  }
  return (
    <p className="b">
      {categoryText(game.category)}
      <br />
      {game.letterHint ? (
        <>
          <span className="dim">{COPY.letters}</span>{" "}
          <span className="pattern">{game.letterHint}</span>
        </>
      ) : (
        <span className="dim">{COPY.rules}</span>
      )}
    </p>
  );
}

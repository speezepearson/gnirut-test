import { type FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import {
  GUESS_SECONDS,
  MAX_WRITING_SECONDS,
  MIN_WRITING_SECONDS,
  MODELS,
} from "../../convex/shared";
import Countdown from "../Countdown";
import { getToken, newToken, saveToken } from "../playerToken";
import { errorMessage } from "./Home";

type GameState = NonNullable<FunctionReturnType<typeof api.games.gameState>>;
type Round = NonNullable<GameState["round"]>;

export default function Game() {
  const { code = "" } = useParams();
  const [token, setToken] = useState(() => getToken(code));
  const state = useQuery(api.games.gameState, { code, token: token ?? undefined });

  if (state === undefined) {
    return <Shell code={code}>{<p className="muted">Loading…</p>}</Shell>;
  }
  if (state === null) {
    return (
      <Shell code={code}>
        <p className="error">No game with code {code.toUpperCase()}.</p>
        <Link to="/" className="link">
          ← Back home
        </Link>
      </Shell>
    );
  }
  if (!state.me) {
    return (
      <Shell code={state.code}>
        <JoinForm
          code={state.code}
          onJoined={(t) => {
            saveToken(state.code, t);
            setToken(t);
          }}
        />
      </Shell>
    );
  }

  const token_ = token!;
  return (
    <Shell code={state.code}>
      {state.round === null ? (
        <Lobby state={state} token={token_} />
      ) : (
        <RoundView state={state} round={state.round} token={token_} />
      )}
    </Shell>
  );
}

function Shell({ code, children }: { code: string; children: React.ReactNode }) {
  return (
    <div className="page">
      <header className="game-header">
        <Link to="/" className="brand">
          GNIRUT
        </Link>
        <span className="game-code" title="Share this code with friends">
          {code.toUpperCase()}
        </span>
      </header>
      {children}
    </div>
  );
}

function JoinForm({ code, onJoined }: { code: string; onJoined: (token: string) => void }) {
  const joinGame = useMutation(api.games.joinGame);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const token = newToken();
    try {
      await joinGame({ code, name, playerToken: token });
      onJoined(token);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>Joining game {code.toUpperCase()}</h2>
      <form onSubmit={onSubmit} className="row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What's your name?"
          maxLength={24}
          autoFocus
          required
        />
        <button type="submit" disabled={busy || !name.trim()}>
          Join
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function PlayerList({ state }: { state: GameState }) {
  const ranked = [...state.players].sort((a, b) => b.score - a.score);
  return (
    <section className="card">
      <h3>Players</h3>
      <ul className="players">
        {ranked.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              {p.isHost && <span className="badge">host</span>}
              {state.me?.playerId === p.id && <span className="badge you">you</span>}
            </span>
            <span className="score">{p.score} pt{p.score === 1 ? "" : "s"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Lobby({ state, token }: { state: GameState; token: string }) {
  const startRound = useMutation(api.rounds.startRound);
  const updateSettings = useMutation(api.games.updateSettings);
  const [error, setError] = useState<string | null>(null);
  const isHost = state.me!.isHost;

  return (
    <>
      <section className="card">
        <h2>Lobby</h2>
        <p className="muted">
          Friends join at this site with code <strong>{state.code}</strong>.
          {state.roundsPlayed > 0 && ` ${state.roundsPlayed} round${state.roundsPlayed === 1 ? "" : "s"} played so far.`}
        </p>
        {isHost ? (
          <>
            <div className="settings">
              <label>
                AI model
                <select
                  value={state.model}
                  onChange={(e) => {
                    setError(null);
                    updateSettings({
                      token,
                      model: e.target.value,
                      writingSeconds: state.writingSeconds,
                    }).catch((err) => setError(errorMessage(err)));
                  }}
                >
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Writing time (seconds)
                <input
                  type="number"
                  min={MIN_WRITING_SECONDS}
                  max={MAX_WRITING_SECONDS}
                  defaultValue={state.writingSeconds}
                  key={state.writingSeconds}
                  onBlur={(e) => {
                    setError(null);
                    const value = Number(e.target.value);
                    if (value !== state.writingSeconds) {
                      updateSettings({
                        token,
                        model: state.model,
                        writingSeconds: value,
                      }).catch((err) => setError(errorMessage(err)));
                    }
                  }}
                />
              </label>
            </div>
            <button
              className="primary"
              onClick={() => {
                setError(null);
                startRound({ token }).catch((err) => setError(errorMessage(err)));
              }}
              disabled={state.players.length < 2}
            >
              Start a round
            </button>
            {state.players.length < 2 && (
              <p className="muted">Waiting for at least one friend to join…</p>
            )}
          </>
        ) : (
          <p className="muted">Waiting for the host to start a round…</p>
        )}
        {error && <p className="error">{error}</p>}
      </section>
      <PlayerList state={state} />
    </>
  );
}

function RoundView({
  state,
  round,
  token,
}: {
  state: GameState;
  round: Round;
  token: string;
}) {
  switch (round.status) {
    case "collecting":
      return <CollectingPhase state={state} round={round} token={token} />;
    case "writing":
      return <WritingPhase round={round} token={token} />;
    case "guessing":
      return <GuessingPhase round={round} token={token} />;
    case "reveal":
      return <RevealPhase state={state} round={round} token={token} />;
  }
}

function CollectingPhase({
  state,
  round,
  token,
}: {
  state: GameState;
  round: Round & { status: "collecting" };
  token: string;
}) {
  const submitQuestion = useMutation(api.rounds.submitQuestion);
  const startWriting = useMutation(api.rounds.startWriting);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isHost = state.me!.isHost;
  const allIn = round.submittedNames.length >= round.totalCount;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await submitQuestion({ token, text });
      setText("");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="card">
      <h2>Round setup — everyone writes a question</h2>
      {round.inRound ? (
        <>
          {round.myQuestionText && (
            <p className="submitted-note">
              Your question: “{round.myQuestionText}”
              <span className="muted"> (you can resubmit to change it)</span>
            </p>
          )}
          <form onSubmit={onSubmit} className="stack">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ask anything — someone (and Claude) will have to answer it…"
              rows={3}
              maxLength={300}
            />
            <button type="submit" disabled={!text.trim()}>
              {round.myQuestionText ? "Replace my question" : "Submit question"}
            </button>
          </form>
        </>
      ) : (
        <p className="muted">
          This round started before you joined — you'll play in the next one.
        </p>
      )}
      <p className="muted">
        Questions in: {round.submittedNames.length} / {round.totalCount}
        {round.submittedNames.length > 0 && <> — {round.submittedNames.join(", ")}</>}
      </p>
      {isHost && (
        <button
          className="primary"
          disabled={!allIn}
          onClick={() => startWriting({ token }).catch((err) => setError(errorMessage(err)))}
        >
          {allIn ? "Start writing!" : "Waiting for all questions…"}
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function wordCount(text: string): number {
  return text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
}

function WritingPhase({
  round,
  token,
}: {
  round: Round & { status: "writing" };
  token: string;
}) {
  const submitAnswer = useMutation(api.rounds.submitAnswer);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const words = wordCount(text);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await submitAnswer({ token, text });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="card">
      <div className="row spread">
        <h2>Write your answer</h2>
        <Countdown deadline={round.writingDeadline} />
      </div>
      {round.inRound && round.myQuestionText ? (
        round.mySubmitted ? (
          <p className="submitted-note">
            Answer submitted. Sit tight while the others (and Claude) finish.
          </p>
        ) : (
          <>
            <p className="question-text">“{round.myQuestionText}”</p>
            <form onSubmit={onSubmit} className="stack">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Answer in 50–100 words. Sound like an AI… or don't."
                rows={6}
                autoFocus
              />
              <div className="row spread">
                <span className={`muted${words >= 50 && words <= 100 ? " ok" : ""}`}>
                  {words} words (aim for 50–100)
                </span>
                <button type="submit" disabled={!text.trim()}>
                  Submit answer
                </button>
              </div>
            </form>
          </>
        )
      ) : (
        <p className="muted">You're spectating this round.</p>
      )}
      <p className="muted">
        Humans done: {round.answersSubmitted} / {round.totalCount} · Claude done:{" "}
        {round.aiDone} / {round.totalCount}
      </p>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function GuessingPhase({
  round,
  token,
}: {
  round: Round & { status: "guessing" };
  token: string;
}) {
  const submitGuess = useMutation(api.rounds.submitGuess);
  const [error, setError] = useState<string | null>(null);
  const canGuess = round.inRound && !round.amWriter && round.myPick === null;

  async function pick(which: "first" | "second") {
    if (!canGuess) return;
    setError(null);
    try {
      await submitGuess({ token, questionIndex: round.questionIndex, pick: which });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="card">
      <div className="row spread">
        <h2>
          Which one is the AI? ({round.questionIndex + 1}/{round.totalQuestions})
        </h2>
        <Countdown deadline={round.guessDeadline} />
      </div>
      <p className="question-text">“{round.questionText}”</p>
      <div className="answers">
        {(["first", "second"] as const).map((which, i) => (
          <button
            key={which}
            className={`answer-card${round.myPick === which ? " picked" : ""}`}
            onClick={() => pick(which)}
            disabled={!canGuess}
          >
            <span className="answer-label">{i === 0 ? "A" : "B"}</span>
            <span className="answer-text">
              {which === "first" ? round.firstAnswer : round.secondAnswer}
            </span>
          </button>
        ))}
      </div>
      {round.amWriter && (
        <p className="muted">One of these is yours — you sit this one out.</p>
      )}
      {round.myPick !== null && <p className="submitted-note">Guess locked in.</p>}
      {!round.inRound && <p className="muted">You're spectating this round.</p>}
      <p className="muted">
        Guesses in: {round.guessCount} / {round.eligibleCount} · {GUESS_SECONDS}s per
        question
      </p>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function RevealPhase({
  state,
  round,
  token,
}: {
  state: GameState;
  round: Round & { status: "reveal" };
  token: string;
}) {
  const backToLobby = useMutation(api.rounds.backToLobby);
  const [error, setError] = useState<string | null>(null);
  const isHost = state.me!.isHost;
  const modelLabel = MODELS.find((m) => m.id === state.model)?.label ?? state.model;

  return (
    <>
      <section className="card">
        <h2>The reveal</h2>
        <ol className="results">
          {round.results.map((r, i) => (
            <li key={i} className="result">
              <p className="question-text">“{r.questionText}”</p>
              <p className="muted">asked by {r.authorName}</p>
              <div className="reveal-answers">
                <div className="reveal-answer human">
                  <h4>{r.writerName} wrote</h4>
                  <p>{r.humanAnswer}</p>
                  {r.humanAnswerOriginal !== r.humanAnswer && (
                    <p className="muted original">originally: “{r.humanAnswerOriginal}”</p>
                  )}
                </div>
                <div className="reveal-answer ai">
                  <h4>Claude wrote</h4>
                  <p>{r.aiAnswer}</p>
                </div>
              </div>
              <p className="muted">
                {r.guesses.length === 0
                  ? "Nobody guessed in time."
                  : r.guesses
                      .map(
                        (g) =>
                          `${g.name} ${g.pickedAi ? "spotted the AI ✓" : `fell for ${r.writerName}'s impression ✗`}`,
                      )
                      .join(" · ")}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <h3>Round scores</h3>
        <ul className="players">
          {round.roundScores.map((s) => (
            <li key={s.name}>
              <span>{s.name}</span>
              <span className="score">
                +{s.points} pt{s.points === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted">
          +1 for spotting the AI ({modelLabel}); +1 every time someone mistakes your
          answer for the AI's.
        </p>
        {isHost && (
          <button
            className="primary"
            onClick={() => backToLobby({ token }).catch((err) => setError(errorMessage(err)))}
          >
            Back to lobby
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      <PlayerList state={state} />
    </>
  );
}

import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthActions } from "@convex-dev/auth/react";
import { Authenticated, Unauthenticated, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { newToken, saveToken } from "../playerToken";

export default function Home() {
  return (
    <div className="page">
      <header className="hero">
        <h1>GNIRUT</h1>
        <p className="tagline">
          Everyone answers a question. So does Claude. Spot the machine.
        </p>
      </header>

      <JoinCard />

      <Unauthenticated>
        <AuthCard />
      </Unauthenticated>
      <Authenticated>
        <HostCard />
      </Authenticated>

      <footer className="footnote">
        Joining a game needs no account. Hosting one needs an account and an
        Anthropic API key (the server uses it to make Claude play).
      </footer>
    </div>
  );
}

function JoinCard() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (trimmed) navigate(`/g/${trimmed}`);
  }

  return (
    <section className="card">
      <h2>Join a game</h2>
      <form onSubmit={onSubmit} className="row">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="GAME CODE"
          maxLength={8}
          className="code-input"
          aria-label="Game code"
        />
        <button type="submit" disabled={!code.trim()}>
          Join
        </button>
      </form>
    </section>
  );
}

function AuthCard() {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const formData = new FormData(e.currentTarget);
    formData.set("flow", flow);
    try {
      await signIn("password", formData);
    } catch {
      setError(
        flow === "signIn"
          ? "Couldn't sign in — check your email and password."
          : "Couldn't sign up — try a different email or a longer password.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>Host a game</h2>
      <p className="muted">
        {flow === "signIn" ? "Sign in to your host account." : "Create a host account."}
      </p>
      <form onSubmit={onSubmit} className="stack">
        <input name="email" type="email" placeholder="email" required autoComplete="email" />
        <input
          name="password"
          type="password"
          placeholder="password"
          required
          autoComplete={flow === "signIn" ? "current-password" : "new-password"}
        />
        <button type="submit" disabled={busy}>
          {flow === "signIn" ? "Sign in" : "Sign up"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      <button
        className="link"
        onClick={() => setFlow(flow === "signIn" ? "signUp" : "signIn")}
      >
        {flow === "signIn" ? "No account? Sign up" : "Have an account? Sign in"}
      </button>
    </section>
  );
}

function HostCard() {
  const { signOut } = useAuthActions();
  const navigate = useNavigate();
  const keyInfo = useQuery(api.settings.apiKeyInfo);
  const setApiKey = useMutation(api.settings.setApiKey);
  const createGame = useMutation(api.games.createGame);

  const [apiKey, setApiKeyInput] = useState("");
  const [hostName, setHostName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingKey, setEditingKey] = useState(false);

  async function onSaveKey(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await setApiKey({ apiKey });
      setApiKeyInput("");
      setEditingKey(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const token = newToken();
      const { code } = await createGame({ hostName, playerToken: token });
      saveToken(code, token);
      navigate(`/g/${code}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const hasKey = keyInfo?.hasKey === true;
  const showKeyForm = !hasKey || editingKey;

  return (
    <section className="card">
      <div className="row spread">
        <h2>Host a game</h2>
        <button className="link" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>

      {keyInfo === undefined ? (
        <p className="muted">Loading…</p>
      ) : showKeyForm ? (
        <form onSubmit={onSaveKey} className="stack">
          <label className="muted">
            Anthropic API key — stored on the server, used for Claude's answers
          </label>
          <div className="row">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="sk-ant-…"
              required
            />
            <button type="submit">Save</button>
            {hasKey && (
              <button type="button" className="link" onClick={() => setEditingKey(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <p className="muted">
          API key saved (…{keyInfo.hasKey ? keyInfo.last4 : ""}){" "}
          <button className="link" onClick={() => setEditingKey(true)}>
            Replace
          </button>
        </p>
      )}

      {hasKey && (
        <form onSubmit={onCreate} className="row" style={{ marginTop: "1rem" }}>
          <input
            value={hostName}
            onChange={(e) => setHostName(e.target.value)}
            placeholder="Your name"
            maxLength={24}
            required
          />
          <button type="submit" disabled={busy || !hostName.trim()}>
            Create game
          </button>
        </form>
      )}

      {error && <p className="error">{error}</p>}
    </section>
  );
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    // Convex wraps thrown errors; surface just the developer message.
    const match = err.message.match(/Uncaught Error: ([^\n]+)/);
    return match ? match[1] : err.message;
  }
  return String(err);
}

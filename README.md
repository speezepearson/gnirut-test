# Gnirut

A party game where everyone answers a question — and so does Claude — and you
try to spot the machine. (It's a reverse Turing test. Read the name backwards.)

## How a game works

1. **Host** creates an account, saves an Anthropic API key (stored server-side,
   used for all of the game's Claude calls), and creates a game. They get a
   short game code, à la Jackbox.
2. **Friends** open the site, enter the code and a name — no account needed.
3. The host **starts a round** (players who join later wait for the next one).
4. Everyone **writes a question**. When all are in, the host hits
   **Start writing**: questions are shuffled and dealt out so nobody gets
   their own, and everyone writes a 50–100 word answer against the clock
   (default 3 minutes, configurable in the lobby).
5. Meanwhile the server forks each question to Claude (model configurable in
   the lobby, default Haiku 4.5) for its own 50–100 word answer. Each human
   answer also gets a spelling/grammar-only cleanup pass from Claude — the
   cleaned version is shown, the original is kept — so typos don't give the
   humans away.
6. When time's up (or everything is in early), each question is shown to the
   group with the human and AI answers in random order. Everyone gets 30
   seconds to guess which one is the AI.
7. The reveal: +1 point for each correct guess you made, +1 point for each
   player who mistook *your* answer for the AI's.

## Stack

- **Frontend:** Vite + React + react-router, deployed to Vercel as a static SPA.
- **Backend:** [Convex](https://convex.dev) — schema in `convex/schema.ts`,
  game logic in `convex/games.ts` / `convex/rounds.ts`, phase timers via the
  Convex scheduler.
- **Auth:** [Convex Auth](https://labs.convex.dev/auth) password provider
  (hosts only; players are identified by a per-game token in localStorage).
- **LLM:** `@anthropic-ai/sdk` from a `"use node"` Convex action
  (`convex/ai.ts`). No streaming on purpose: answers are only revealed after
  the writing phase ends, so there is nothing to stream to anyone — plain
  actions that store the finished text keep it simple, and Convex reactivity
  handles the live UI updates.

## Local development

```sh
npm install
npx convex dev        # terminal 1 — local backend (or a cloud dev deployment)
npm run dev           # terminal 2 — Vite on :5173
```

Convex Auth needs three environment variables on the deployment (see
"Deploying" for how to generate them): `JWT_PRIVATE_KEY`, `JWKS`, `SITE_URL`.

## Deploying

### 1. Convex (backend)

```sh
npx convex login
npx convex dev --configure=new   # create the project; sets CONVEX_DEPLOYMENT in .env.local
```

Set the auth variables on the **prod** deployment (the same three are needed on
your dev deployment too):

```sh
node scripts/generate-auth-keys.cjs   # prints JWT_PRIVATE_KEY and JWKS
npx convex env set JWT_PRIVATE_KEY --prod -- "<printed value>"
npx convex env set JWKS --prod -- "<printed value>"
npx convex env set SITE_URL --prod https://<your-vercel-domain>
npx convex deploy
```

### 2. Vercel (frontend)

```sh
npx vercel link
npx vercel deploy --prod
```

Configure the Vercel project with:

- Build command: `npx convex deploy --cmd 'npm run build'` (deploys backend and
  builds the frontend with `VITE_CONVEX_URL` pointing at it), **or** plain
  `npm run build` with a `VITE_CONVEX_URL` env var set to your Convex prod URL
  (`https://<deployment>.convex.cloud`).
- For the `--cmd` flow, add a `CONVEX_DEPLOY_KEY` env var (Convex dashboard →
  Settings → Deploy key).

`vercel.json` already rewrites all routes to `index.html` for client-side
routing.

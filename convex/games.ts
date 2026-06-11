import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { cleanName, getActiveRound, requirePlayer } from "./lib";
import {
  DEFAULT_MODEL,
  DEFAULT_WRITING_SECONDS,
  MAX_NAME_LENGTH,
  MAX_WRITING_SECONDS,
  MIN_WRITING_SECONDS,
  MODELS,
} from "./shared";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I/O — easy to read aloud
const CODE_LENGTH = 4;

function generateCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export const createGame = mutation({
  args: { hostName: v.string(), playerToken: v.string() },
  handler: async (ctx, { hostName, playerToken }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Sign in to create a game");
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!settings) throw new Error("Save your Anthropic API key before creating a game");

    const name = cleanName(hostName, MAX_NAME_LENGTH);

    let code = "";
    for (let attempt = 0; attempt < 50 && !code; attempt++) {
      const candidate = generateCode();
      const clash = await ctx.db
        .query("games")
        .withIndex("by_code", (q) => q.eq("code", candidate))
        .unique();
      if (!clash) code = candidate;
    }
    if (!code) throw new Error("Couldn't allocate a game code — try again");

    const gameId = await ctx.db.insert("games", {
      code,
      hostUserId: userId,
      model: DEFAULT_MODEL,
      writingSeconds: DEFAULT_WRITING_SECONDS,
    });
    await ctx.db.insert("players", { gameId, name, token: playerToken, isHost: true });
    return { code };
  },
});

export const joinGame = mutation({
  args: { code: v.string(), name: v.string(), playerToken: v.string() },
  handler: async (ctx, { code, name, playerToken }) => {
    const game = await ctx.db
      .query("games")
      .withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase()))
      .unique();
    if (!game) throw new Error("No game with that code");

    // Idempotent: rejoining with a token we already know is a no-op.
    const existing = await ctx.db
      .query("players")
      .withIndex("by_token", (q) => q.eq("token", playerToken))
      .unique();
    if (existing) return { code: game.code };

    const cleaned = cleanName(name, MAX_NAME_LENGTH);
    const players = await ctx.db
      .query("players")
      .withIndex("by_game", (q) => q.eq("gameId", game._id))
      .collect();
    if (players.some((p) => p.name.toLowerCase() === cleaned.toLowerCase())) {
      throw new Error("Someone in this game already has that name");
    }
    await ctx.db.insert("players", {
      gameId: game._id,
      name: cleaned,
      token: playerToken,
      isHost: false,
    });
    return { code: game.code };
  },
});

export const updateSettings = mutation({
  args: { token: v.string(), model: v.string(), writingSeconds: v.number() },
  handler: async (ctx, { token, model, writingSeconds }) => {
    const player = await requirePlayer(ctx, token);
    if (!player.isHost) throw new Error("Only the host can change settings");
    const round = await getActiveRound(ctx, player.gameId);
    if (round) throw new Error("Settings can only be changed between rounds");
    if (!MODELS.some((m) => m.id === model)) throw new Error("Unknown model");
    const seconds = Math.round(writingSeconds);
    if (seconds < MIN_WRITING_SECONDS || seconds > MAX_WRITING_SECONDS) {
      throw new Error(
        `Writing time must be between ${MIN_WRITING_SECONDS} and ${MAX_WRITING_SECONDS} seconds`,
      );
    }
    await ctx.db.patch(player.gameId, { model, writingSeconds: seconds });
  },
});

// The single reactive query driving the whole game UI. Tailored to the
// caller's player token so unrevealed information never reaches the client.
export const gameState = query({
  args: { code: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, { code, token }) => {
    const game = await ctx.db
      .query("games")
      .withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase()))
      .unique();
    if (!game) return null;

    const players = await ctx.db
      .query("players")
      .withIndex("by_game", (q) => q.eq("gameId", game._id))
      .collect();
    const me = token ? (players.find((p) => p.token === token) ?? null) : null;
    const nameOf = (playerId: string) =>
      players.find((p) => p._id === playerId)?.name ?? "???";

    const rounds = await ctx.db
      .query("rounds")
      .withIndex("by_game", (q) => q.eq("gameId", game._id))
      .collect();

    // Cumulative scores over every round that has reached reveal.
    const totals = new Map<string, number>();
    const bump = (playerId: string) =>
      totals.set(playerId, (totals.get(playerId) ?? 0) + 1);
    for (const round of rounds) {
      if (round.status !== "reveal" && round.status !== "done") continue;
      const questions = await ctx.db
        .query("questions")
        .withIndex("by_round", (q) => q.eq("roundId", round._id))
        .collect();
      const guesses = await ctx.db
        .query("guesses")
        .withIndex("by_round", (q) => q.eq("roundId", round._id))
        .collect();
      for (const guess of guesses) {
        if (guess.pickedAi) {
          bump(guess.playerId);
        } else {
          const question = questions.find((q) => q._id === guess.questionId);
          if (question?.assignedPlayerId) bump(question.assignedPlayerId);
        }
      }
    }

    const active = rounds.find((r) => r.status !== "done") ?? null;
    let round = null;
    if (active) {
      const questions = await ctx.db
        .query("questions")
        .withIndex("by_round", (q) => q.eq("roundId", active._id))
        .collect();
      const inRound = me ? active.playerIds.includes(me._id) : false;

      if (active.status === "collecting") {
        const myQuestion = me
          ? (questions.find((q) => q.authorPlayerId === me._id) ?? null)
          : null;
        round = {
          status: "collecting" as const,
          inRound,
          submittedNames: questions.map((q) => nameOf(q.authorPlayerId)),
          totalCount: active.playerIds.length,
          myQuestionText: myQuestion?.text ?? null,
        };
      } else if (active.status === "writing") {
        const mine = me
          ? (questions.find((q) => q.assignedPlayerId === me._id) ?? null)
          : null;
        round = {
          status: "writing" as const,
          inRound,
          writingDeadline: active.writingDeadline ?? 0,
          myQuestionText: mine?.text ?? null,
          mySubmitted: !!mine?.humanAnswer,
          answersSubmitted: questions.filter((q) => q.humanAnswer).length,
          aiDone: questions.filter((q) => q.aiStatus !== "pending").length,
          totalCount: questions.length,
        };
      } else if (active.status === "guessing") {
        const idx = active.currentQuestionIndex ?? 0;
        const question = questions.find((q) => q.orderIndex === idx);
        if (!question) return null; // shouldn't happen
        const guesses = await ctx.db
          .query("guesses")
          .withIndex("by_question", (q) => q.eq("questionId", question._id))
          .collect();
        const myGuess = me ? (guesses.find((g) => g.playerId === me._id) ?? null) : null;
        const humanFirst = question.humanFirst ?? true;
        let myPick: "first" | "second" | null = null;
        if (myGuess) {
          myPick = myGuess.pickedAi === !humanFirst ? "first" : "second";
        }
        round = {
          status: "guessing" as const,
          inRound,
          questionIndex: idx,
          totalQuestions: questions.length,
          questionText: question.text,
          firstAnswer: humanFirst ? (question.humanAnswerCleaned ?? "") : (question.aiAnswer ?? ""),
          secondAnswer: humanFirst ? (question.aiAnswer ?? "") : (question.humanAnswerCleaned ?? ""),
          guessDeadline: active.guessDeadline ?? 0,
          amWriter: me ? question.assignedPlayerId === me._id : false,
          myPick,
          guessCount: guesses.length,
          eligibleCount: active.playerIds.filter((id) => id !== question.assignedPlayerId)
            .length,
        };
      } else if (active.status === "reveal") {
        const allGuesses = await ctx.db
          .query("guesses")
          .withIndex("by_round", (q) => q.eq("roundId", active._id))
          .collect();
        const sorted = [...questions].sort(
          (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0),
        );
        const results = sorted.map((q) => {
          const qGuesses = allGuesses.filter((g) => g.questionId === q._id);
          return {
            questionText: q.text,
            authorName: nameOf(q.authorPlayerId),
            writerName: q.assignedPlayerId ? nameOf(q.assignedPlayerId) : "???",
            humanAnswer: q.humanAnswerCleaned ?? "",
            humanAnswerOriginal: q.humanAnswer ?? "",
            aiAnswer: q.aiAnswer ?? "",
            guesses: qGuesses.map((g) => ({
              name: nameOf(g.playerId),
              pickedAi: g.pickedAi,
            })),
          };
        });
        const roundPoints = new Map<string, number>();
        for (const id of active.playerIds) roundPoints.set(id, 0);
        for (const guess of allGuesses) {
          if (guess.pickedAi) {
            roundPoints.set(guess.playerId, (roundPoints.get(guess.playerId) ?? 0) + 1);
          } else {
            const question = questions.find((q) => q._id === guess.questionId);
            if (question?.assignedPlayerId) {
              roundPoints.set(
                question.assignedPlayerId,
                (roundPoints.get(question.assignedPlayerId) ?? 0) + 1,
              );
            }
          }
        }
        round = {
          status: "reveal" as const,
          inRound,
          results,
          roundScores: active.playerIds
            .map((id) => ({ name: nameOf(id), points: roundPoints.get(id) ?? 0 }))
            .sort((a, b) => b.points - a.points),
        };
      }
    }

    return {
      code: game.code,
      model: game.model,
      writingSeconds: game.writingSeconds,
      roundsPlayed: rounds.filter((r) => r.status === "done").length,
      me: me ? { playerId: me._id, name: me.name, isHost: me.isHost } : null,
      players: players.map((p) => ({
        id: p._id,
        name: p.name,
        isHost: p.isHost,
        score: totals.get(p._id) ?? 0,
      })),
      round,
    };
  },
});

import { v } from "convex/values";
import { internalMutation, internalQuery, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { getActiveRound, requirePlayer, shuffle } from "./lib";
import {
  AI_FALLBACK_ANSWER,
  GUESS_SECONDS,
  MAX_ANSWER_LENGTH,
  MAX_QUESTION_LENGTH,
  NO_ANSWER_PLACEHOLDER,
} from "./shared";

export const startRound = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const player = await requirePlayer(ctx, token);
    if (!player.isHost) throw new Error("Only the host can start a round");
    const existing = await getActiveRound(ctx, player.gameId);
    if (existing) throw new Error("A round is already in progress");
    const players = await ctx.db
      .query("players")
      .withIndex("by_game", (q) => q.eq("gameId", player.gameId))
      .collect();
    if (players.length < 2) throw new Error("You need at least 2 players to start a round");
    await ctx.db.insert("rounds", {
      gameId: player.gameId,
      status: "collecting",
      playerIds: shuffle(players.map((p) => p._id)),
    });
  },
});

export const submitQuestion = mutation({
  args: { token: v.string(), text: v.string() },
  handler: async (ctx, { token, text }) => {
    const player = await requirePlayer(ctx, token);
    const round = await getActiveRound(ctx, player.gameId);
    if (!round || round.status !== "collecting") {
      throw new Error("Questions aren't being collected right now");
    }
    if (!round.playerIds.includes(player._id)) {
      throw new Error("You joined after this round started — you'll be in the next one");
    }
    const trimmed = text.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!trimmed) throw new Error("Please write a question");
    const existing = await ctx.db
      .query("questions")
      .withIndex("by_round_author", (q) =>
        q.eq("roundId", round._id).eq("authorPlayerId", player._id),
      )
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { text: trimmed });
    } else {
      await ctx.db.insert("questions", {
        roundId: round._id,
        gameId: player.gameId,
        authorPlayerId: player._id,
        text: trimmed,
        aiStatus: "pending",
      });
    }
  },
});

export const startWriting = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const player = await requirePlayer(ctx, token);
    if (!player.isHost) throw new Error("Only the host can start the writing phase");
    const round = await getActiveRound(ctx, player.gameId);
    if (!round || round.status !== "collecting") {
      throw new Error("This round isn't collecting questions");
    }
    const questions = await ctx.db
      .query("questions")
      .withIndex("by_round", (q) => q.eq("roundId", round._id))
      .collect();
    const byAuthor = new Map(questions.map((q) => [q.authorPlayerId, q]));
    for (const playerId of round.playerIds) {
      if (!byAuthor.has(playerId)) {
        throw new Error("Waiting on questions from some players");
      }
    }

    // Shuffle, then rotate by a random offset so nobody answers their own
    // question (for n >= 2).
    const order = shuffle(round.playerIds);
    const n = order.length;
    const rotation = n > 1 ? 1 + Math.floor(Math.random() * (n - 1)) : 0;
    const displayOrder = shuffle(questions.map((q) => q._id));
    const orderIndexById = new Map(displayOrder.map((id, i) => [id, i]));

    for (let i = 0; i < n; i++) {
      const question = byAuthor.get(order[i])!;
      await ctx.db.patch(question._id, {
        assignedPlayerId: order[(i + rotation) % n],
        orderIndex: orderIndexById.get(question._id),
        humanFirst: Math.random() < 0.5,
      });
      await ctx.scheduler.runAfter(0, internal.ai.generateAnswer, {
        questionId: question._id,
      });
    }

    const game = (await ctx.db.get(round.gameId))!;
    await ctx.db.patch(round._id, {
      status: "writing",
      writingDeadline: Date.now() + game.writingSeconds * 1000,
    });
    await ctx.scheduler.runAfter(game.writingSeconds * 1000, internal.rounds.finishWriting, {
      roundId: round._id,
    });
  },
});

export const submitAnswer = mutation({
  args: { token: v.string(), text: v.string() },
  handler: async (ctx, { token, text }) => {
    const player = await requirePlayer(ctx, token);
    const round = await getActiveRound(ctx, player.gameId);
    if (!round || round.status !== "writing") {
      throw new Error("The writing phase is over");
    }
    const questions = await ctx.db
      .query("questions")
      .withIndex("by_round", (q) => q.eq("roundId", round._id))
      .collect();
    const mine = questions.find((q) => q.assignedPlayerId === player._id);
    if (!mine) throw new Error("You don't have a question this round");
    if (mine.humanAnswer) throw new Error("You already submitted your answer");
    const trimmed = text.trim().slice(0, MAX_ANSWER_LENGTH);
    if (!trimmed) throw new Error("Please write an answer");
    await ctx.db.patch(mine._id, { humanAnswer: trimmed });
    await ctx.scheduler.runAfter(0, internal.ai.cleanupAnswer, { questionId: mine._id });
  },
});

export const submitGuess = mutation({
  args: {
    token: v.string(),
    questionIndex: v.number(),
    pick: v.union(v.literal("first"), v.literal("second")),
  },
  handler: async (ctx, { token, questionIndex, pick }) => {
    const player = await requirePlayer(ctx, token);
    const round = await getActiveRound(ctx, player.gameId);
    if (
      !round ||
      round.status !== "guessing" ||
      round.currentQuestionIndex !== questionIndex
    ) {
      throw new Error("Too late — this question is closed");
    }
    if (!round.playerIds.includes(player._id)) {
      throw new Error("You're not in this round");
    }
    const questions = await ctx.db
      .query("questions")
      .withIndex("by_round", (q) => q.eq("roundId", round._id))
      .collect();
    const question = questions.find((q) => q.orderIndex === questionIndex);
    if (!question) throw new Error("Question not found");
    if (question.assignedPlayerId === player._id) {
      throw new Error("You wrote one of these answers — sit this one out");
    }
    const guesses = await ctx.db
      .query("guesses")
      .withIndex("by_question", (q) => q.eq("questionId", question._id))
      .collect();
    if (guesses.some((g) => g.playerId === player._id)) {
      throw new Error("You already guessed");
    }
    const humanFirst = question.humanFirst ?? true;
    await ctx.db.insert("guesses", {
      questionId: question._id,
      roundId: round._id,
      playerId: player._id,
      pickedAi: humanFirst ? pick === "second" : pick === "first",
    });

    // Everyone eligible has guessed? Move on without waiting for the timer.
    const eligible = round.playerIds.filter((id) => id !== question.assignedPlayerId);
    if (guesses.length + 1 >= eligible.length) {
      await advance(ctx, round._id, questionIndex);
    }
  },
});

export const backToLobby = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const player = await requirePlayer(ctx, token);
    if (!player.isHost) throw new Error("Only the host can end the round");
    const round = await getActiveRound(ctx, player.gameId);
    if (!round || round.status !== "reveal") throw new Error("No round to end");
    await ctx.db.patch(round._id, { status: "done" });
  },
});

// ---------------------------------------------------------------------------
// Internal: phase transitions

// Fired by the scheduler at the writing deadline, and directly (via
// maybeFinishWritingEarly) once every answer is in. Idempotent.
export const finishWriting = internalMutation({
  args: { roundId: v.id("rounds") },
  handler: async (ctx, { roundId }) => {
    await finishWritingNow(ctx, roundId);
  },
});

async function finishWritingNow(ctx: MutationCtx, roundId: Id<"rounds">) {
  const round = await ctx.db.get(roundId);
  if (!round || round.status !== "writing") return;
  const questions = await ctx.db
    .query("questions")
    .withIndex("by_round", (q) => q.eq("roundId", roundId))
    .collect();
  for (const question of questions) {
    const patch: {
      humanAnswer?: string;
      humanAnswerCleaned?: string;
      aiStatus?: "error";
      aiAnswer?: string;
    } = {};
    if (!question.humanAnswer) {
      patch.humanAnswer = NO_ANSWER_PLACEHOLDER;
      patch.humanAnswerCleaned = NO_ANSWER_PLACEHOLDER;
    } else if (!question.humanAnswerCleaned) {
      // Cleanup didn't finish in time — use the original as-is.
      patch.humanAnswerCleaned = question.humanAnswer;
    }
    if (question.aiStatus === "pending") {
      patch.aiStatus = "error";
      patch.aiAnswer = AI_FALLBACK_ANSWER;
    }
    if (Object.keys(patch).length > 0) await ctx.db.patch(question._id, patch);
  }
  await ctx.db.patch(roundId, {
    status: "guessing",
    currentQuestionIndex: 0,
    guessDeadline: Date.now() + GUESS_SECONDS * 1000,
  });
  await ctx.scheduler.runAfter(GUESS_SECONDS * 1000, internal.rounds.advanceQuestion, {
    roundId,
    fromIndex: 0,
  });
}

async function maybeFinishWritingEarly(ctx: MutationCtx, roundId: Id<"rounds">) {
  const round = await ctx.db.get(roundId);
  if (!round || round.status !== "writing") return;
  const questions = await ctx.db
    .query("questions")
    .withIndex("by_round", (q) => q.eq("roundId", roundId))
    .collect();
  const allDone = questions.every(
    (q) => q.humanAnswerCleaned !== undefined && q.aiStatus !== "pending",
  );
  if (allDone) await finishWritingNow(ctx, roundId);
}

// Fired by the scheduler 30s after a question opens, and directly when the
// last eligible guess comes in. The fromIndex check makes stale timers no-ops.
export const advanceQuestion = internalMutation({
  args: { roundId: v.id("rounds"), fromIndex: v.number() },
  handler: async (ctx, { roundId, fromIndex }) => {
    await advance(ctx, roundId, fromIndex);
  },
});

async function advance(ctx: MutationCtx, roundId: Id<"rounds">, fromIndex: number) {
  const round = await ctx.db.get(roundId);
  if (!round || round.status !== "guessing" || round.currentQuestionIndex !== fromIndex) {
    return;
  }
  const questions = await ctx.db
    .query("questions")
    .withIndex("by_round", (q) => q.eq("roundId", roundId))
    .collect();
  const next = fromIndex + 1;
  if (next < questions.length) {
    await ctx.db.patch(roundId, {
      currentQuestionIndex: next,
      guessDeadline: Date.now() + GUESS_SECONDS * 1000,
    });
    await ctx.scheduler.runAfter(GUESS_SECONDS * 1000, internal.rounds.advanceQuestion, {
      roundId,
      fromIndex: next,
    });
  } else {
    await ctx.db.patch(roundId, { status: "reveal", guessDeadline: undefined });
  }
}

// ---------------------------------------------------------------------------
// Internal: bridge to the AI actions in ai.ts

export const questionContext = internalQuery({
  args: { questionId: v.id("questions") },
  handler: async (ctx, { questionId }) => {
    const question = await ctx.db.get(questionId);
    if (!question) return null;
    const round = await ctx.db.get(question.roundId);
    if (!round || round.status !== "writing") return null;
    const game = await ctx.db.get(question.gameId);
    if (!game) return null;
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", game.hostUserId))
      .unique();
    if (!settings) return null;
    return {
      questionText: question.text,
      humanAnswer: question.humanAnswer ?? null,
      model: game.model,
      apiKey: settings.anthropicApiKey,
    };
  },
});

export const recordAiAnswer = internalMutation({
  args: { questionId: v.id("questions"), answer: v.union(v.string(), v.null()) },
  handler: async (ctx, { questionId, answer }) => {
    const question = await ctx.db.get(questionId);
    if (!question || question.aiStatus !== "pending") return;
    const round = await ctx.db.get(question.roundId);
    if (!round || round.status !== "writing") return;
    await ctx.db.patch(questionId, {
      aiAnswer: answer ?? AI_FALLBACK_ANSWER,
      aiStatus: answer ? "done" : "error",
    });
    await maybeFinishWritingEarly(ctx, question.roundId);
  },
});

export const recordCleanedAnswer = internalMutation({
  args: { questionId: v.id("questions"), cleaned: v.union(v.string(), v.null()) },
  handler: async (ctx, { questionId, cleaned }) => {
    const question = await ctx.db.get(questionId);
    if (!question || !question.humanAnswer || question.humanAnswerCleaned !== undefined) {
      return;
    }
    const round = await ctx.db.get(question.roundId);
    if (!round || round.status !== "writing") return;
    await ctx.db.patch(questionId, {
      humanAnswerCleaned: cleaned?.trim() || question.humanAnswer,
    });
    await maybeFinishWritingEarly(ctx, question.roundId);
  },
});

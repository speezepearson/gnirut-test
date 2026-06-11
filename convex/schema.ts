import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";

export default defineSchema({
  ...authTables,

  // One row per account that has saved an Anthropic API key.
  userSettings: defineTable({
    userId: v.id("users"),
    anthropicApiKey: v.string(),
  }).index("by_user", ["userId"]),

  games: defineTable({
    code: v.string(),
    hostUserId: v.id("users"),
    model: v.string(),
    writingSeconds: v.number(),
  }).index("by_code", ["code"]),

  players: defineTable({
    gameId: v.id("games"),
    name: v.string(),
    token: v.string(),
    isHost: v.boolean(),
  })
    .index("by_game", ["gameId"])
    .index("by_token", ["token"]),

  rounds: defineTable({
    gameId: v.id("games"),
    status: v.union(
      v.literal("collecting"),
      v.literal("writing"),
      v.literal("guessing"),
      v.literal("reveal"),
      v.literal("done"),
    ),
    // Snapshot of who is playing this round; later joiners wait in the lobby.
    playerIds: v.array(v.id("players")),
    writingDeadline: v.optional(v.number()),
    currentQuestionIndex: v.optional(v.number()),
    guessDeadline: v.optional(v.number()),
  }).index("by_game", ["gameId"]),

  questions: defineTable({
    roundId: v.id("rounds"),
    gameId: v.id("games"),
    authorPlayerId: v.id("players"),
    text: v.string(),
    // Set when writing starts:
    assignedPlayerId: v.optional(v.id("players")),
    orderIndex: v.optional(v.number()),
    humanFirst: v.optional(v.boolean()),
    // Written during the writing phase:
    humanAnswer: v.optional(v.string()),
    humanAnswerCleaned: v.optional(v.string()),
    aiStatus: v.union(v.literal("pending"), v.literal("done"), v.literal("error")),
    aiAnswer: v.optional(v.string()),
  })
    .index("by_round", ["roundId"])
    .index("by_round_author", ["roundId", "authorPlayerId"]),

  guesses: defineTable({
    questionId: v.id("questions"),
    roundId: v.id("rounds"),
    playerId: v.id("players"),
    // true = this player picked the AI-written answer (a correct guess).
    pickedAi: v.boolean(),
  })
    .index("by_question", ["questionId"])
    .index("by_round", ["roundId"]),
});

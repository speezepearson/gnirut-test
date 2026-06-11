"use node";

import { v } from "convex/values";
import Anthropic from "@anthropic-ai/sdk";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

const ANSWER_SYSTEM =
  "You are a player in a party game. You will be shown a question written by " +
  "another player. Answer it in 50-100 words. Respond with only your answer: " +
  "plain conversational text, no markdown, no lists, and no preamble like " +
  '"Here is my answer".';

const CLEANUP_SYSTEM =
  "You are a copy editor. Correct obvious spelling, grammar, and punctuation " +
  "mistakes in the text the user sends. Do not change the wording, meaning, " +
  "tone, or style in any other way. If there is nothing to correct, return " +
  "the text exactly as it is. Respond with only the corrected text: no " +
  "preamble, no quotation marks around it, no commentary.";

async function callClaude(
  apiKey: string,
  model: string,
  system: string,
  userText: string,
): Promise<string | null> {
  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model,
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: userText }],
    });
    const text = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
    return text || null;
  } catch (error) {
    console.error("Anthropic call failed:", error);
    return null;
  }
}

// Forked off for every question as soon as the writing phase starts.
export const generateAnswer = internalAction({
  args: { questionId: v.id("questions") },
  handler: async (ctx, { questionId }) => {
    const info = await ctx.runQuery(internal.rounds.questionContext, { questionId });
    if (!info) return;
    const answer = await callClaude(info.apiKey, info.model, ANSWER_SYSTEM, info.questionText);
    await ctx.runMutation(internal.rounds.recordAiAnswer, { questionId, answer });
  },
});

// Fired when a human answer is submitted: fix typos, store alongside original.
export const cleanupAnswer = internalAction({
  args: { questionId: v.id("questions") },
  handler: async (ctx, { questionId }) => {
    const info = await ctx.runQuery(internal.rounds.questionContext, { questionId });
    if (!info || !info.humanAnswer) return;
    const cleaned = await callClaude(info.apiKey, info.model, CLEANUP_SYSTEM, info.humanAnswer);
    await ctx.runMutation(internal.rounds.recordCleanedAnswer, { questionId, cleaned });
  },
});

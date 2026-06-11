import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

export const setApiKey = mutation({
  args: { apiKey: v.string() },
  handler: async (ctx, { apiKey }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not signed in");
    const trimmed = apiKey.trim();
    if (!trimmed.startsWith("sk-ant-")) {
      throw new Error("That doesn't look like an Anthropic API key (should start with sk-ant-)");
    }
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { anthropicApiKey: trimmed });
    } else {
      await ctx.db.insert("userSettings", { userId, anthropicApiKey: trimmed });
    }
  },
});

// Never returns the key itself — just enough to render the settings UI.
export const apiKeyInfo = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!settings) return { hasKey: false as const };
    return { hasKey: true as const, last4: settings.anthropicApiKey.slice(-4) };
  },
});

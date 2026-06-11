// Plain helper functions shared by games.ts / rounds.ts (no registered functions).
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

export async function playerByToken(ctx: QueryCtx, token: string) {
  return await ctx.db
    .query("players")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
}

export async function requirePlayer(ctx: QueryCtx, token: string) {
  const player = await playerByToken(ctx, token);
  if (!player) throw new Error("Player not found — try rejoining the game");
  return player;
}

// A game has at most one round that isn't "done".
export async function getActiveRound(
  ctx: QueryCtx,
  gameId: Id<"games">,
): Promise<Doc<"rounds"> | null> {
  const rounds = await ctx.db
    .query("rounds")
    .withIndex("by_game", (q) => q.eq("gameId", gameId))
    .collect();
  return rounds.find((r) => r.status !== "done") ?? null;
}

export function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cleanName(raw: string, maxLength: number): string {
  const name = raw.trim().replace(/\s+/g, " ").slice(0, maxLength);
  if (!name) throw new Error("Please enter a name");
  return name;
}

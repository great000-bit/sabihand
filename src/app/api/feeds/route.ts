import { NextResponse } from "next/server";
import { nextFeedSeed, rankFeedPosts, type FeedSortMode } from "@/lib/feed-rank";
import { getViewer } from "@/server/session";
import { loadFeedPosts } from "@/server/social";

export const dynamic = "force-dynamic";

function parseMode(raw: string | null): FeedSortMode {
  if (raw === "latest" || raw === "top") return raw;
  return "for-you";
}

/** Returns live feed posts ranked with a fresh per-request seed so refreshes always surface a lively mix. */
export async function GET(req: Request) {
  const viewer = await getViewer();
  const url = new URL(req.url);
  const mode = parseMode(url.searchParams.get("mode"));
  const rawSeed = Number(url.searchParams.get("seed"));
  const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? Math.floor(rawSeed) : nextFeedSeed();
  const rawPosts = await loadFeedPosts(viewer?.id ?? null);
  const posts = rankFeedPosts(rawPosts, { seed, mode });

  return NextResponse.json(
    { posts, seed, mode },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}

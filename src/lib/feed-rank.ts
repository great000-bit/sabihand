import type { FeedPost } from "@/lib/types";

export type FeedSortMode = "for-you" | "latest" | "top";

/** Custom window event fired when the user taps Feeds (or the logo) while already on /feeds. */
export const FEEDS_REFRESH_EVENT = "sabihand:feeds-refresh";

/** Fast deterministic PRNG (Mulberry32) so SSR and hydration always agree on a given seed. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function nextFeedSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1;
}

export interface RankFeedOptions {
  seed?: number;
  mode?: FeedSortMode;
  /** Post IDs the user just saw near the top; demoted slightly on refresh so fresh posts rise. */
  seenIds?: ReadonlySet<string>;
  /** Post IDs to keep pinned at the very top (e.g., posts the user just published). */
  pinnedIds?: ReadonlySet<string>;
  nowMs?: number;
}

function authorKey(p: FeedPost): string {
  return p.artisanId ?? p.authorId ?? p.authorName;
}

/**
 * Ranks posts like a live social feed:
 * - "for-you": blends recency, engagement, media richness, verified trust, freshness penalty on recently seen
 *   posts, and seeded jitter, then interleaves authors & trades so the stream feels diverse on every refresh.
 * - "latest": newest posts first.
 * - "top": highest engagement (likes + weighted comments) with light seeded tie-breaking.
 */
export function rankFeedPosts(posts: FeedPost[], options: RankFeedOptions = {}): FeedPost[] {
  if (posts.length <= 1) return [...posts];

  const mode: FeedSortMode = options.mode ?? "for-you";
  const nowMs = options.nowMs ?? Date.now();
  const seenIds = options.seenIds ?? new Set<string>();
  const pinnedIds = options.pinnedIds ?? new Set<string>();
  const rand = mulberry32(options.seed ?? 1);

  const pinned: FeedPost[] = [];
  const rest: FeedPost[] = [];
  for (const p of posts) {
    if (pinnedIds.has(p.id)) pinned.push(p);
    else rest.push(p);
  }
  pinned.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (mode === "latest") {
    rest.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return [...pinned, ...rest];
  }

  if (mode === "top") {
    const scored = rest.map((post) => {
      const engagement = post.likeCount + post.comments.length * 2.5;
      return { post, score: engagement + rand() * 1.2 };
    });
    scored.sort((a, b) => b.score - a.score);
    return [...pinned, ...scored.map((s) => s.post)];
  }

  // "for-you": live social algorithm with freshness & diversity
  const scored = rest.map((post) => {
    const ageHours = Math.max(0, (nowMs - new Date(post.createdAt).getTime()) / 3_600_000);
    // Smooth recency curve (stays gentle across seed posts spanning several weeks)
    const recencyScore = 34 * Math.exp(-ageHours / (24 * 14));
    const engagementScore = Math.log1p(post.likeCount + post.comments.length * 2.5) * 7.5;
    const mediaBoost = post.imageId ? 6.5 : 0;
    const verifiedBoost = post.artisanVerified ? 4.5 : 0;
    const discussionBoost = post.comments.length > 0 ? Math.min(post.comments.length * 1.5, 6) : 0;
    // Strong enough jitter that each refresh reshuffles the top meaningfully while keeping quality high
    const jitter = rand() * 38;
    // Demote posts already viewed at the top of the previous pass so fresh items come forward
    const seenPenalty = seenIds.has(post.id) ? 26 : 0;

    return {
      post,
      score: recencyScore + engagementScore + mediaBoost + verifiedBoost + discussionBoost + jitter - seenPenalty,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Greedy diversity pass: avoid back-to-back same author and avoid 3+ consecutive same trade
  const remaining = scored.map((s) => s.post);
  const result: FeedPost[] = [];
  let prevAuthor = "";
  let prevTrade = "";
  let prevPrevTrade = "";

  while (remaining.length > 0) {
    let pickIdx = 0;
    for (let i = 0; i < Math.min(remaining.length, 10); i++) {
      const candidate = remaining[i];
      const sameAuthor = authorKey(candidate) === prevAuthor;
      const candidateTrade = candidate.trade ?? "";
      const tripleTrade = Boolean(candidateTrade && candidateTrade === prevTrade && candidateTrade === prevPrevTrade);
      if (!sameAuthor && !tripleTrade) {
        pickIdx = i;
        break;
      }
    }
    const [picked] = remaining.splice(pickIdx, 1);
    result.push(picked);
    prevAuthor = authorKey(picked);
    prevPrevTrade = prevTrade;
    prevTrade = picked.trade ?? "";
  }

  return [...pinned, ...result];
}

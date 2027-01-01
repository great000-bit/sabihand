import { describe, expect, it } from "vitest";
import { rankFeedPosts } from "@/lib/feed-rank";
import type { FeedPost, Trade } from "@/lib/types";

function makePost(overrides: Partial<FeedPost> & { id: string }): FeedPost {
  return {
    authorId: `u-${overrides.id}`,
    authorName: `Author ${overrides.id}`,
    authorRole: "artisan",
    trade: "plumbing",
    body: `Post ${overrides.id}`,
    likeCount: 5,
    likedByMe: false,
    comments: [],
    createdAt: "2026-12-20T12:00:00.000Z",
    ...overrides,
  };
}

describe("rankFeedPosts", () => {
  const trades: Trade[] = ["electrical", "plumbing", "carpentry"];
  const sample: FeedPost[] = Array.from({ length: 18 }, (_, i) =>
    makePost({
      id: `p${i}`,
      authorId: `a${i % 6}`,
      authorName: `Artisan ${i % 6}`,
      trade: trades[i % 3],
      imageId: i % 2 === 0 ? `img-${i}` : undefined,
      likeCount: i * 3,
      createdAt: new Date(Date.UTC(2026, 11, 10 + (i % 15), 10, 0, 0)).toISOString(),
    }),
  );

  it("is deterministic for the same seed", () => {
    const first = rankFeedPosts(sample, { seed: 42, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    const second = rankFeedPosts(sample, { seed: 42, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    expect(first.map((p) => p.id)).toEqual(second.map((p) => p.id));
  });

  it("reshuffles the order across different seeds", () => {
    const a = rankFeedPosts(sample, { seed: 101, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    const b = rankFeedPosts(sample, { seed: 9999, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    expect(a.map((p) => p.id)).not.toEqual(b.map((p) => p.id));
  });

  it("demotes recently seen posts so refreshes bring fresh content forward", () => {
    const first = rankFeedPosts(sample, { seed: 123, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    const seenIds = new Set(first.slice(0, 6).map((p) => p.id));
    const next = rankFeedPosts(sample, { seed: 123, mode: "for-you", seenIds, nowMs: Date.UTC(2026, 11, 30) });
    const stillInTop6 = next.slice(0, 6).filter((p) => seenIds.has(p.id)).length;
    expect(stillInTop6).toBeLessThan(6);
  });

  it("keeps pinned posts at the top and sorts latest strictly by date", () => {
    const pinnedIds = new Set(["p1"]);
    const latest = rankFeedPosts(sample, { mode: "latest", pinnedIds });
    expect(latest[0].id).toBe("p1");
    expect(new Date(latest[1].createdAt).getTime()).toBeGreaterThanOrEqual(new Date(latest[2].createdAt).getTime());
  });

  it("avoids consecutive duplicate authors in for-you ranking", () => {
    const ranked = rankFeedPosts(sample, { seed: 777, mode: "for-you", nowMs: Date.UTC(2026, 11, 30) });
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].authorId).not.toBe(ranked[i - 1].authorId);
    }
  });
});

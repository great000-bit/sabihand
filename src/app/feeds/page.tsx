import { FeedsClient } from "@/components/feeds-client";
import { nextFeedSeed, rankFeedPosts } from "@/lib/feed-rank";
import { getViewer } from "@/server/session";
import { loadFeedPosts } from "@/server/social";

export const metadata = { title: "Feeds" };
export const dynamic = "force-dynamic";

export default async function FeedsPage({ searchParams }: { searchParams: Promise<{ compose?: string }> }) {
  const [viewer, sp] = await Promise.all([getViewer(), searchParams]);
  const rawPosts = await loadFeedPosts(viewer?.id ?? null);
  const seed = nextFeedSeed();
  const posts = rankFeedPosts(rawPosts, { seed, mode: "for-you" });
  return <FeedsClient initialPosts={posts} initialSeed={seed} initialCompose={sp.compose === "1"} />;
}

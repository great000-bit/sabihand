import { FeedsClient } from "@/components/feeds-client";
import { getViewer } from "@/server/session";
import { loadFeedPosts } from "@/server/social";

export const metadata = { title: "Feeds" };
export const dynamic = "force-dynamic";

export default async function FeedsPage({ searchParams }: { searchParams: Promise<{ compose?: string }> }) {
  const [viewer, sp] = await Promise.all([getViewer(), searchParams]);
  const posts = await loadFeedPosts(viewer?.id ?? null);
  return <FeedsClient initialPosts={posts} initialCompose={sp.compose === "1"} />;
}

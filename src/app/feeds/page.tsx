import { FeedsClient } from "@/components/feeds-client";
import { getViewer } from "@/server/session";
import { loadFeedPosts } from "@/server/social";

export const metadata = { title: "Feeds" };
export const dynamic = "force-dynamic";

export default async function FeedsPage() {
  const viewer = await getViewer();
  const posts = await loadFeedPosts(viewer?.id ?? null);
  return <FeedsClient initialPosts={posts} />;
}

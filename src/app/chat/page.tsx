import { ChatInbox } from "@/components/chat-inbox";
import { listChatThreads } from "@/server/chat";
import { dbConfigured } from "@/server/db";
import { getViewer } from "@/server/session";

export const metadata = { title: "Chat" };
export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ booking?: string }> }) {
  const [viewer, sp] = await Promise.all([getViewer(), searchParams]);
  let threads: Awaited<ReturnType<typeof listChatThreads>> = [];
  if (viewer && dbConfigured) {
    try {
      threads = await listChatThreads(viewer.id);
    } catch (e) {
      console.error("chat page load failed", e);
    }
  }
  return <ChatInbox initialThreads={threads} initialBookingId={sp.booking} />;
}

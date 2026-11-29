import { getViewer } from "@/server/session";
import { listChatThreads } from "@/server/chat";
import { dbConfigured } from "@/server/db";

export const dynamic = "force-dynamic";

/** Lists all booking chat threads for the signed-in user with latest snippet and unread count. */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in to view chats." }, { status: 401 });
  if (!dbConfigured) return Response.json({ threads: [] });
  try {
    const threads = await listChatThreads(viewer.id);
    return Response.json({ threads }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("listChatThreads failed", e);
    return Response.json({ threads: [] });
  }
}

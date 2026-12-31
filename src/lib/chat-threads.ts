import { areaLabel, tradeById } from "./catalog";
import type { BookingStatus, ChatThreadSummary } from "./types";

export type ThreadTab = "inbox" | "live" | "requests";

export interface EnrichedThread extends ChatThreadSummary {
  liveUnread: number;
}

const LIVE_STATUSES = new Set<BookingStatus>([
  "accepted",
  "awaiting_payment",
  "confirmed",
  "in_progress",
  "disputed",
]);

export function isLiveThread(status: BookingStatus): boolean {
  return LIVE_STATUSES.has(status);
}

export function isRequestThread(thread: EnrichedThread): boolean {
  return thread.status === "pending_response" || thread.liveUnread > 0;
}

export function filterThreads(
  threads: EnrichedThread[],
  options: { tab: ThreadTab; unreadOnly: boolean; query: string },
): EnrichedThread[] {
  const q = options.query.trim().toLowerCase();
  return threads.filter((t) => {
    if (options.unreadOnly && t.liveUnread <= 0) return false;
    if (options.tab === "live" && !isLiveThread(t.status)) return false;
    if (options.tab === "requests" && !isRequestThread(t)) return false;
    if (!q) return true;
    const hay = `${t.otherName} ${t.title} ${tradeById(t.trade).label} ${areaLabel(t.areaId)} ${t.lastMessage ?? ""}`.toLowerCase();
    return hay.includes(q);
  });
}

/** Compact Threads-style relative timestamp: now, 8m, 2h, 3d, 1w, 2mo. */
export function compactTimeAgo(iso?: string, nowMs = Date.now()): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - then) / 1000));
  if (diffSec < 60) return "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}

/** Returns booking IDs whose counterpart name appears more than once so rows stay unambiguous. */
export function duplicateNames(threads: ChatThreadSummary[]): Set<string> {
  const counts = new Map<string, number>();
  for (const t of threads) {
    const key = t.otherName.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [name, count] of counts) {
    if (count > 1) dupes.add(name);
  }
  return dupes;
}

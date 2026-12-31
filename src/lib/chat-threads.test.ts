import { describe, expect, it } from "vitest";
import type { EnrichedThread } from "./chat-threads";
import { compactTimeAgo, duplicateNames, filterThreads } from "./chat-threads";

const sample: EnrichedThread[] = [
  {
    bookingId: "b1",
    title: "Fix kitchen leak",
    trade: "plumbing",
    areaId: "lagos-lekki",
    status: "in_progress",
    otherName: "Tunde Plumbing",
    lastMessage: "On my way now",
    unread: 0,
    liveUnread: 0,
  },
  {
    bookingId: "b2",
    title: "Install inverter",
    trade: "electrical",
    areaId: "lagos-yaba",
    status: "pending_response",
    otherName: "Obi Volt",
    lastMessage: "Can we inspect tomorrow?",
    unread: 2,
    liveUnread: 2,
  },
  {
    bookingId: "b3",
    title: "Bathroom shower valve",
    trade: "plumbing",
    areaId: "lagos-ikeja",
    status: "completed",
    otherName: "Tunde Plumbing",
    lastMessage: "Thanks for confirming!",
    unread: 0,
    liveUnread: 0,
  },
];

describe("chat-threads helpers", () => {
  it("filters by Inbox, Live chats, Requests, unread toggle, and search query", () => {
    expect(filterThreads(sample, { tab: "inbox", unreadOnly: false, query: "" })).toHaveLength(3);
    expect(filterThreads(sample, { tab: "live", unreadOnly: false, query: "" }).map((t) => t.bookingId)).toEqual(["b1"]);
    expect(filterThreads(sample, { tab: "requests", unreadOnly: false, query: "" }).map((t) => t.bookingId)).toEqual(["b2"]);
    expect(filterThreads(sample, { tab: "inbox", unreadOnly: true, query: "" }).map((t) => t.bookingId)).toEqual(["b2"]);
    expect(filterThreads(sample, { tab: "inbox", unreadOnly: false, query: "inverter" }).map((t) => t.bookingId)).toEqual(["b2"]);
    expect(filterThreads(sample, { tab: "inbox", unreadOnly: false, query: "ikeja" }).map((t) => t.bookingId)).toEqual(["b3"]);
  });

  it("formats compact Threads-style timestamps", () => {
    const now = Date.UTC(2026, 11, 31, 12, 0, 0);
    expect(compactTimeAgo(undefined, now)).toBe("");
    expect(compactTimeAgo(new Date(now - 20_000).toISOString(), now)).toBe("now");
    expect(compactTimeAgo(new Date(now - 8 * 60_000).toISOString(), now)).toBe("8m");
    expect(compactTimeAgo(new Date(now - 3 * 3600_000).toISOString(), now)).toBe("3h");
    expect(compactTimeAgo(new Date(now - 2 * 86_400_000).toISOString(), now)).toBe("2d");
    expect(compactTimeAgo(new Date(now - 14 * 86_400_000).toISOString(), now)).toBe("2w");
  });

  it("flags duplicate contact names for subtle job disambiguation", () => {
    const dupes = duplicateNames(sample);
    expect(dupes.has("tunde plumbing")).toBe(true);
    expect(dupes.has("obi volt")).toBe(false);
  });
});

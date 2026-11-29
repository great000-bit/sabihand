"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, BadgeCheck, MessageSquare, Search, ShieldCheck } from "lucide-react";
import { areaLabel, tradeById } from "@/lib/catalog";
import { useStore } from "@/lib/store";
import type { ChatThreadSummary } from "@/lib/types";
import { useUnread } from "@/lib/unread";
import { Avatar } from "./artisan-card";
import { ChatPanel } from "./chat-panel";
import { SignedInOnly } from "./gate";
import { Card, LinkButton, StatusPill } from "./ui";

function shortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  if (sameDay) return d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function InboxView({ initialThreads }: { initialThreads: ChatThreadSummary[] }) {
  const { viewer, me } = useStore();
  const unread = useUnread();
  const [threads, setThreads] = useState<ChatThreadSummary[]>(initialThreads);
  const [selectedId, setSelectedId] = useState<string | null>(initialThreads[0]?.bookingId ?? null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");

  useEffect(() => {
    if (!viewer) return;
    let stopped = false;
    const sync = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/chat/threads", { cache: "no-store" });
        if (!res.ok || stopped) return;
        const data = (await res.json()) as { threads?: ChatThreadSummary[] };
        if (data.threads && !stopped) {
          setThreads(data.threads);
        }
      } catch {
        /* ignore offline poll failures */
      }
    };
    const timer = setInterval(sync, 15000);
    window.addEventListener("focus", sync);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [viewer]);

  const enriched = useMemo(() => {
    return threads.map((t) => ({
      ...t,
      liveUnread: unread.byBooking[t.bookingId] ?? t.unread,
    }));
  }, [threads, unread.byBooking]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter((t) => {
      if (filter === "unread" && t.liveUnread <= 0) return false;
      if (!q) return true;
      return `${t.otherName} ${t.title} ${tradeById(t.trade).label} ${areaLabel(t.areaId)} ${t.lastMessage ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [enriched, filter, query]);

  const active = useMemo(() => {
    return enriched.find((t) => t.bookingId === selectedId) ?? filtered[0] ?? null;
  }, [enriched, filtered, selectedId]);

  if (!viewer) return null;

  if (threads.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold sm:text-4xl">Messages</h1>
          <p className="mt-1 text-slate">Direct client and artisan conversations linked to your bookings.</p>
        </div>
        <Card className="mx-auto max-w-xl p-8 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gold/15 text-gold">
            <MessageSquare className="h-6 w-6" aria-hidden />
          </div>
          <h2 className="mt-4 text-2xl font-extrabold">No conversations yet</h2>
          <p className="mt-2 text-slate">
            {me
              ? "When customers request your services or accept your quote on an open job, their messages appear here."
              : "Request an artisan or post an open job to start chatting safely inside Sabihand."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <LinkButton href="/jobs" variant="gold">
              {me ? "Browse open jobs" : "Go to jobs"}
            </LinkButton>
            {!me && (
              <LinkButton href="/artisans" variant="ghost">
                Find an artisan
              </LinkButton>
            )}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold sm:text-4xl">Messages</h1>
          <p className="mt-1 text-sm text-slate">
            Client and artisan threads. Phone numbers and outside contact handles stay blocked automatically.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-verified">
          <ShieldCheck className="h-4 w-4" aria-hidden /> Contact guard active
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-[340px_minmax(0,1fr)] md:items-start">
        {/* Thread list (hidden on mobile when a conversation is opened) */}
        <Card className={`overflow-hidden ${mobileOpen ? "hidden md:block" : "block"}`}>
          <div className="space-y-3 border-b border-line p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search messages or jobs"
                aria-label="Search conversations"
                className="min-h-10 w-full rounded-full border border-line bg-solid pl-10 pr-4 text-sm text-ink placeholder:text-muted focus:border-trust focus:outline-none"
              />
            </div>

            <div className="flex gap-1 rounded-full border border-line bg-white/5 p-1" role="tablist">
              {(
                [
                  ["all", "All"],
                  ["unread", "Unread"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={filter === id}
                  onClick={() => setFilter(id)}
                  className={`flex-1 rounded-full py-1.5 text-xs font-extrabold uppercase tracking-wide transition ${filter === id ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ul className="max-h-[65vh] divide-y divide-line/60 overflow-y-auto">
            {filtered.length === 0 ? (
              <li className="p-6 text-center text-sm text-muted">No conversations match your filter.</li>
            ) : (
              filtered.map((t) => {
                const isSelected = active?.bookingId === t.bookingId;
                return (
                  <li key={t.bookingId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(t.bookingId);
                        setMobileOpen(true);
                      }}
                      className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${isSelected ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}
                    >
                      <Avatar
                        name={t.otherName}
                        size={42}
                        trade={t.trade}
                        photoId={t.otherPhotoId}
                        verified={t.otherVerified}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1 font-extrabold text-ink">
                            <span className="truncate text-sm">{t.otherName}</span>
                            {t.otherVerified && <BadgeCheck className="h-3.5 w-3.5 flex-none text-verified" aria-hidden />}
                          </span>
                          <span className="flex-none text-[11px] font-medium text-muted">{shortTime(t.lastMessageAt)}</span>
                        </div>
                        <p className="truncate text-xs font-semibold text-gold">{t.title}</p>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-xs text-slate">
                            {t.lastMessage ?? "No messages yet — open to start chatting"}
                          </p>
                          {t.liveUnread > 0 && (
                            <span className="flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-extrabold text-midnight tabular-nums">
                              {t.liveUnread > 9 ? "9+" : t.liveUnread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </Card>

        {/* Active Conversation Pane */}
        <div className={`min-w-0 space-y-3 ${mobileOpen ? "block" : "hidden md:block"}`}>
          {active ? (
            <>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label="Back to chat list"
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-line text-ink hover:bg-white/10 md:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate font-extrabold text-ink">{active.title}</h2>
                      <StatusPill status={active.status} />
                    </div>
                    <p className="truncate text-xs text-muted">
                      {tradeById(active.trade).label} · {areaLabel(active.areaId)}
                    </p>
                  </div>
                </div>
                <Link
                  href={`/requests/${active.bookingId}`}
                  className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 px-3.5 text-xs font-bold text-ink transition hover:border-gold hover:text-gold"
                >
                  Job &amp; escrow
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </Card>

              <ChatPanel
                key={active.bookingId}
                bookingId={active.bookingId}
                viewerId={viewer.id}
                otherName={active.otherName}
              />
            </>
          ) : (
            <Card className="p-10 text-center text-slate">Select a conversation to read and reply.</Card>
          )}
        </div>
      </div>
    </div>
  );
}

export function ChatInbox({ initialThreads }: { initialThreads: ChatThreadSummary[] }) {
  return (
    <SignedInOnly title="Sign in to open your messages">
      <InboxView initialThreads={initialThreads} />
    </SignedInOnly>
  );
}

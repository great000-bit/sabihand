"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Briefcase,
  Compass,
  Home,
  MessageSquare,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  SquarePen,
  User,
  X,
} from "lucide-react";
import { areaLabel, tradeById } from "@/lib/catalog";
import {
  compactTimeAgo,
  duplicateNames,
  filterThreads,
  type EnrichedThread,
  type ThreadTab,
} from "@/lib/chat-threads";
import { useStore } from "@/lib/store";
import type { ChatThreadSummary } from "@/lib/types";
import { useUnread } from "@/lib/unread";
import { Avatar } from "./artisan-card";
import { ChatPanel } from "./chat-panel";
import { Logo } from "./chrome";
import { SignedInOnly } from "./gate";
import { LinkButton } from "./ui";

const TABS: { id: ThreadTab; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "live", label: "Live chats" },
  { id: "requests", label: "Requests" },
];

function DesktopRail({ unreadTotal }: { unreadTotal: number }) {
  const { me } = useStore();

  const navItems = [
    { href: "/feeds", label: "Feeds", icon: Home, active: false },
    { href: "/artisans", label: "Find pros", icon: Search, active: false },
    { href: "/chat", label: "Messages", icon: Send, active: true, badge: unreadTotal },
    { href: "/jobs", label: "Jobs", icon: Briefcase, active: false },
    { href: "/account", label: "Account", icon: User, active: false },
  ];

  return (
    <aside
      aria-label="Primary workspace navigation"
      className="hidden h-full flex-col justify-between border-r border-line/60 bg-mist px-2.5 py-5 md:flex lg:px-4"
    >
      <div className="space-y-6">
        <Link
          href="/feeds"
          aria-label="Sabihand home"
          className="flex h-10 items-center justify-center rounded-xl px-1 lg:justify-start lg:px-2"
        >
          <span className="hidden lg:inline-flex">
            <Logo width={120} />
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold font-display text-base font-extrabold text-midnight lg:hidden">
            S
          </span>
        </Link>

        <nav className="space-y-1" aria-label="Main">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={item.active ? "page" : undefined}
                className={`flex h-11 items-center justify-center gap-3 rounded-xl px-2.5 text-[15px] transition lg:justify-start lg:px-3 ${
                  item.active
                    ? "bg-white/[0.09] font-bold text-ink"
                    : "font-medium text-slate hover:bg-white/[0.05] hover:text-ink"
                }`}
              >
                <Icon className="h-[20px] w-[20px] flex-none" aria-hidden />
                <span className="hidden truncate lg:inline">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="ml-auto hidden min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-extrabold leading-5 text-midnight tabular-nums lg:inline-flex">
                    {item.badge > 9 ? "9+" : item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="hidden border-t border-line/50 pt-4 lg:block">
          <p className="mb-2 px-3 text-xs font-semibold text-muted">Shortcuts</p>
          <div className="space-y-0.5 text-sm">
            <Link
              href="/jobs"
              className="flex items-center gap-3 rounded-xl px-3 py-2 text-slate transition hover:bg-white/[0.05] hover:text-ink"
            >
              <Briefcase className="h-4 w-4 text-muted" aria-hidden />
              <span className="truncate">{me ? "Browse open jobs" : "Post a job"}</span>
            </Link>
            {me ? (
              <Link
                href={`/artisans/${me.id}`}
                className="flex items-center gap-3 rounded-xl px-3 py-2 text-slate transition hover:bg-white/[0.05] hover:text-ink"
              >
                <Compass className="h-4 w-4 text-muted" aria-hidden />
                <span className="truncate">Public profile</span>
              </Link>
            ) : (
              <Link
                href="/artisan/join"
                className="flex items-center gap-3 rounded-xl px-3 py-2 text-gold/90 transition hover:bg-white/[0.05] hover:text-gold"
              >
                <Compass className="h-4 w-4" aria-hidden />
                <span className="truncate">Offer your services</span>
              </Link>
            )}
          </div>
        </div>
      </div>

      <Link
        href="/feeds?compose=1"
        aria-label="New post"
        title="New post"
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-sm font-bold text-mist transition hover:bg-white"
      >
        <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden />
        <span className="hidden lg:inline">New post</span>
      </Link>
    </aside>
  );
}

function InboxView({
  initialThreads,
  initialBookingId,
}: {
  initialThreads: ChatThreadSummary[];
  initialBookingId?: string;
}) {
  const { viewer, me } = useStore();
  const unread = useUnread();
  const hasRequestedBooking = Boolean(
    initialBookingId && initialThreads.some((t) => t.bookingId === initialBookingId),
  );
  const [threads, setThreads] = useState<ChatThreadSummary[]>(initialThreads);
  const [selectedId, setSelectedId] = useState<string | null>(
    hasRequestedBooking ? initialBookingId! : initialThreads[0]?.bookingId ?? null,
  );
  const [mobileOpen, setMobileOpen] = useState(hasRequestedBooking);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<ThreadTab>("inbox");
  const [unreadOnly, setUnreadOnly] = useState(false);

  // Hide mobile floating bottom tab bar while an active conversation fills the phone screen.
  useEffect(() => {
    const root = document.documentElement;
    if (mobileOpen) {
      root.dataset.chatThread = "open";
    } else {
      delete root.dataset.chatThread;
    }
    return () => {
      delete root.dataset.chatThread;
    };
  }, [mobileOpen]);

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

  const enriched: EnrichedThread[] = useMemo(() => {
    return threads.map((t) => ({
      ...t,
      liveUnread: unread.byBooking[t.bookingId] ?? t.unread,
    }));
  }, [threads, unread.byBooking]);

  const dupes = useMemo(() => duplicateNames(threads), [threads]);

  const filtered = useMemo(
    () => filterThreads(enriched, { tab, unreadOnly, query }),
    [enriched, tab, unreadOnly, query],
  );

  const active = useMemo(() => {
    return enriched.find((t) => t.bookingId === selectedId) ?? filtered[0] ?? null;
  }, [enriched, filtered, selectedId]);

  if (!viewer) return null;

  if (threads.length === 0) {
    return (
      <div className="min-h-[100dvh] w-full bg-mist md:grid md:h-[100dvh] md:grid-cols-[72px_minmax(0,1fr)] lg:grid-cols-[232px_minmax(0,1fr)]">
        <DesktopRail unreadTotal={unread.total} />

        <div className="flex min-h-[100dvh] flex-col px-5 pb-28 pt-5 md:min-h-0 md:items-center md:justify-center md:p-10">
          <div className="mb-10 flex items-center justify-between md:hidden">
            <h1 className="font-display text-[32px] font-extrabold leading-none tracking-tight text-ink">
              Messages
            </h1>
            <Link
              href="/jobs"
              aria-label="Browse jobs"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white/[0.05] text-ink"
            >
              <SquarePen className="h-5 w-5" aria-hidden />
            </Link>
          </div>

          <div className="mx-auto my-auto max-w-sm text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.07] text-ink">
              <MessageSquare className="h-6 w-6" aria-hidden />
            </div>
            <h2 className="mt-4 text-2xl font-extrabold text-ink">No messages yet</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate">
              {me
                ? "When customers request your services or accept your quote on an open job, conversations appear here."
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
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full bg-mist md:grid md:h-[100dvh] md:grid-cols-[72px_320px_minmax(0,1fr)] lg:grid-cols-[232px_360px_minmax(0,1fr)]">
      {/* Column 1: Desktop & Tablet Left Vertical Rail (Threads-style) */}
      <DesktopRail unreadTotal={unread.total} />

      {/* Column 2: Threads Messages Inbox List (Full-screen on mobile until a thread is opened) */}
      <aside
        aria-label="Messages"
        className={`flex min-h-[100dvh] flex-col border-line/60 bg-mist md:h-full md:min-h-0 md:border-r ${
          mobileOpen ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="flex flex-col gap-3.5 px-4 pb-3 pt-4 md:px-4 md:pt-5">
          {/* Header: Large Threads title on mobile, clean title + compose action on both */}
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-[32px] font-extrabold leading-none tracking-tight text-ink md:text-[22px]">
              Messages
            </h1>
            <Link
              href="/jobs"
              aria-label={me ? "Browse open jobs" : "Post a job to start chatting"}
              title={me ? "Browse open jobs" : "Start a new request"}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white/[0.05] text-ink transition hover:bg-white/[0.11] md:h-9 md:w-9 md:border-transparent md:bg-transparent"
            >
              <SquarePen className="h-5 w-5" aria-hidden />
            </Link>
          </div>

          {/* Search input: below pills on mobile (matching Threads iOS), above pills on desktop (matching Threads Web) */}
          <div className="relative order-3 md:order-2">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search messages"
              className="h-11 w-full rounded-2xl bg-white/[0.07] pl-10 pr-9 text-[15px] text-ink placeholder:text-muted focus:bg-white/[0.10] focus:outline-none md:h-10 md:rounded-full md:text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-white/10 hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Pill filter row: above Search on mobile (Threads iOS), below Search on desktop (Threads Web) */}
          <div className="no-scrollbar order-2 flex items-center gap-2 overflow-x-auto pb-0.5 md:order-3">
            <button
              type="button"
              onClick={() => setUnreadOnly((v) => !v)}
              aria-pressed={unreadOnly}
              aria-label="Toggle unread only"
              title={unreadOnly ? "Showing unread only" : "Filter unread only"}
              className={`inline-flex h-10 w-10 flex-none items-center justify-center rounded-full border transition md:h-9 md:w-9 ${
                unreadOnly
                  ? "border-ink bg-ink text-mist"
                  : "border-line/70 bg-white/[0.06] text-ink hover:bg-white/[0.12]"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
            </button>

            <div className="flex items-center gap-2" role="tablist" aria-label="Message folders">
              {TABS.map((t) => {
                const selected = tab === t.id;
                return (
                  <button
                    key={t.id}
                    role="tab"
                    type="button"
                    aria-selected={selected}
                    onClick={() => setTab(t.id)}
                    className={`relative min-h-10 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition active:scale-95 md:min-h-9 md:px-3.5 md:text-[13px] ${
                      selected
                        ? "border-transparent font-bold text-mist"
                        : "border-line/70 bg-white/[0.04] text-ink hover:bg-white/[0.09]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="chat-folder-pill"
                        transition={{ type: "spring", stiffness: 440, damping: 34 }}
                        aria-hidden
                        className="absolute inset-0 rounded-full bg-ink"
                      />
                    )}
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Thread Rows */}
        <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-28 pt-1 md:pb-4">
          {filtered.length === 0 ? (
            <li className="px-4 py-12 text-center">
              <p className="text-sm font-medium text-muted">No conversations match this view.</p>
              <button
                type="button"
                onClick={() => {
                  setTab("inbox");
                  setUnreadOnly(false);
                  setQuery("");
                }}
                className="mt-3 text-sm font-semibold text-link hover:underline"
              >
                Show all chats
              </button>
            </li>
          ) : (
            filtered.map((t, idx) => {
              const isSelected = active?.bookingId === t.bookingId;
              const hasUnread = t.liveUnread > 0;
              const showDisambig = dupes.has(t.otherName.trim().toLowerCase());
              const previewBase = t.lastMessage
                ? showDisambig
                  ? `${t.title}: ${t.lastMessage}`
                  : t.lastMessage
                : t.title;
              const age = compactTimeAgo(t.lastMessageAt);

              return (
                <motion.li
                  key={t.bookingId}
                  initial={idx < 10 ? { opacity: 0, y: 8 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: Math.min(idx, 8) * 0.025, ease: [0.22, 1, 0.36, 1] }}
                >
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => {
                      setSelectedId(t.bookingId);
                      setMobileOpen(true);
                    }}
                    className={`flex min-h-[72px] w-full items-center gap-3.5 rounded-2xl px-2.5 py-2.5 text-left transition ${
                      isSelected ? "md:bg-white/[0.08]" : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <Avatar
                      name={t.otherName}
                      size={50}
                      trade={t.trade}
                      photoId={t.otherPhotoId}
                      verified={t.otherVerified}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-[15px] ${
                            hasUnread ? "font-extrabold text-ink" : "font-bold text-ink"
                          }`}
                        >
                          {t.otherName}
                        </span>
                        {t.otherVerified && (
                          <BadgeCheck className="h-3.5 w-3.5 flex-none text-link" aria-hidden />
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center gap-1 text-sm">
                        <span
                          className={`truncate ${
                            hasUnread ? "font-semibold text-ink" : "text-muted"
                          }`}
                        >
                          {previewBase}
                        </span>
                        {age && (
                          <span className="flex-none whitespace-nowrap text-muted tabular-nums">
                            · {age}
                          </span>
                        )}
                      </div>
                    </div>

                    {hasUnread && (
                      <span
                        aria-label={`${t.liveUnread} unread`}
                        className="h-2.5 w-2.5 flex-none rounded-full bg-gold"
                      />
                    )}
                  </motion.button>
                </motion.li>
              );
            })
          )}
        </ul>
      </aside>

      {/* Column 3: Active Threads Conversation Pane */}
      <div className={`min-h-0 min-w-0 flex-col md:flex md:h-full ${mobileOpen ? "flex" : "hidden md:flex"}`}>
        {active ? (
          <ChatPanel
            key={active.bookingId}
            bookingId={active.bookingId}
            viewerId={viewer.id}
            otherName={active.otherName}
            variant="threads"
            subtitle={`${active.title} · ${tradeById(active.trade).label} · ${areaLabel(active.areaId)}`}
            bookingHref={`/requests/${active.bookingId}`}
            otherTrade={active.trade}
            otherPhotoId={active.otherPhotoId}
            otherVerified={active.otherVerified}
            onBack={() => setMobileOpen(false)}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-10 text-center text-sm text-muted">
            Select a conversation to read and reply.
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatInbox({
  initialThreads,
  initialBookingId,
}: {
  initialThreads: ChatThreadSummary[];
  initialBookingId?: string;
}) {
  return (
    <SignedInOnly title="Sign in to open your messages">
      <InboxView initialThreads={initialThreads} initialBookingId={initialBookingId} />
    </SignedInOnly>
  );
}

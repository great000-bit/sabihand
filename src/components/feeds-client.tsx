"use client";

import AOS from "aos";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Globe,
  ImagePlus,
  MessageCircle,
  MessageSquare,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  User,
  X,
} from "lucide-react";
import { areaLabel, STATES, areasInState, tradeById, TRADES } from "@/lib/catalog";
import { containsContactInfo } from "@/lib/contact-guard";
import { FEEDS_REFRESH_EVENT, nextFeedSeed, rankFeedPosts, type FeedSortMode } from "@/lib/feed-rank";
import { imageSrc } from "@/lib/image-src";
import { uploadPhoto } from "@/lib/resize-image";
import { useStore } from "@/lib/store";
import { useUnread } from "@/lib/unread";
import type { FeedPost, Trade } from "@/lib/types";
import { addFeedComment, createFeedPost, deleteFeedPost, toggleFeedLike } from "@/server/v2-actions";
import { Avatar } from "./artisan-card";
import { Button, ErrorNote, LinkButton } from "./ui";

const PAGE_SIZE = 20;
const COLLAPSE_AT = 190;

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diff / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function truncateAtWord(text: string, limit: number): { preview: string; truncated: boolean } {
  const paragraphs = text.split("\n");
  if (text.length <= limit && paragraphs.length <= 3) {
    return { preview: text, truncated: false };
  }
  const head = paragraphs.slice(0, 3).join("\n");
  const slice = head.length > limit ? head.slice(0, limit) : head;
  const lastSpace = slice.lastIndexOf(" ");
  const clean = lastSpace > 80 ? slice.slice(0, lastSpace) : slice;
  return { preview: clean.trimEnd(), truncated: true };
}

export function FeedsClient({
  initialPosts,
  initialSeed = 1,
  initialCompose = false,
}: {
  initialPosts: FeedPost[];
  initialSeed?: number;
  initialCompose?: boolean;
}) {
  const { viewer, me, config, state } = useStore();
  const unread = useUnread();
  const router = useRouter();

  const [posts, setPosts] = useState<FeedPost[]>(initialPosts);
  const [sortMode, setSortMode] = useState<FeedSortMode>("for-you");
  const [feedSeed, setFeedSeed] = useState<number>(initialSeed);
  const [refreshing, setRefreshing] = useState(false);
  const [shuffleSeq, setShuffleSeq] = useState(0);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<"all" | "artisan" | "customer">("all");
  const [tradeFilter, setTradeFilter] = useState<Trade | "">("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const rawPoolRef = useRef<FeedPost[]>(initialPosts);
  const seenTopRef = useRef<Set<string>>(new Set());
  const refreshingRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const postsRef = useRef<FeedPost[]>(posts);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  // Composer state
  const [composerOpen, setComposerOpen] = useState(initialCompose);
  const [body, setBody] = useState("");
  const [trade, setTrade] = useState<Trade | "">(me?.trade ?? "");
  const [stateId, setStateId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [imageId, setImageId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  // Story lightbox viewer
  const [activeStoryIndex, setActiveStoryIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!initialCompose) return;
    const id = setTimeout(() => {
      composerRef.current?.focus();
      composerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 40);
    return () => clearTimeout(id);
  }, [initialCompose]);

  // Per-post UI states
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [commentError, setCommentError] = useState<Record<string, string | null>>({});
  const [commentBusy, setCommentBusy] = useState<Record<string, boolean>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const commentInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Sync fresh server posts after router.refresh() while keeping the user's sort mode
  const [prevInitial, setPrevInitial] = useState(initialPosts);
  if (initialPosts !== prevInitial) {
    setPrevInitial(initialPosts);
    setPosts(rankFeedPosts(initialPosts, { seed: feedSeed, mode: sortMode }));
  }

  useEffect(() => {
    rawPoolRef.current = initialPosts;
  }, [initialPosts]);

  const showRefreshNotice = useCallback((text: string) => {
    setRefreshNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setRefreshNotice(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const triggerRefresh = useCallback(
    async (opts?: { mode?: FeedSortMode; scrollToTop?: boolean; announce?: boolean }) => {
      if (refreshingRef.current) return;
      const nextMode = opts?.mode ?? sortMode;
      const shouldScroll = opts?.scrollToTop ?? true;
      const shouldAnnounce = opts?.announce ?? true;

      refreshingRef.current = true;
      setRefreshing(true);
      setSortMode(nextMode);

      if (shouldScroll) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      // Track the top posts from the current view so the next shuffle surfaces genuinely fresh items
      if (nextMode === "for-you") {
        const currentTop = postsRef.current.slice(0, 12).map((p) => p.id);
        const nextSeen = new Set(seenTopRef.current);
        for (const id of currentTop) nextSeen.add(id);
        // Once most of the pool has rotated through, reset seen tracking so every post stays alive
        if (nextSeen.size >= Math.max(12, Math.floor(rawPoolRef.current.length * 0.65))) {
          seenTopRef.current = new Set(currentTop);
        } else {
          seenTopRef.current = nextSeen;
        }
      }

      const freshSeed = nextFeedSeed();
      setFeedSeed(freshSeed);

      let pool = rawPoolRef.current;
      try {
        const res = await fetch(`/api/feeds?mode=${encodeURIComponent(nextMode)}&seed=${freshSeed}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { posts?: FeedPost[] };
          if (Array.isArray(data.posts) && data.posts.length > 0) {
            pool = data.posts;
            rawPoolRef.current = data.posts;
          }
        }
      } catch {
        /* fallback gracefully to reshuffling the loaded feed pool */
      }

      // Guarantee a crisp visual spin even when response is near-instant
      await new Promise((r) => window.setTimeout(r, 220));

      const ranked = rankFeedPosts(pool, {
        seed: freshSeed,
        mode: nextMode,
        seenIds: nextMode === "for-you" ? seenTopRef.current : undefined,
      });

      setPosts(ranked);
      setVisibleCount(PAGE_SIZE);
      setShuffleSeq((n) => n + 1);
      setRefreshing(false);
      refreshingRef.current = false;

      if (shouldAnnounce) {
        const msg =
          nextMode === "latest"
            ? "Showing latest posts"
            : nextMode === "top"
              ? "Showing top posts"
              : "Feed refreshed · Fresh mix";
        showRefreshNotice(msg);
      }

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduced) {
        window.setTimeout(() => AOS.refresh(), 90);
      }
    },
    [sortMode, showRefreshNotice],
  );

  // Listen for taps on the Feeds nav item / logo while already on /feeds
  useEffect(() => {
    const onRefresh = () => {
      void triggerRefresh({ mode: sortMode, scrollToTop: true, announce: true });
    };
    window.addEventListener(FEEDS_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(FEEDS_REFRESH_EVENT, onRefresh);
  }, [sortMode, triggerRefresh]);

  const areas = stateId ? areasInState(stateId) : [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (roleFilter !== "all" && p.authorRole !== roleFilter) return false;
      if (tradeFilter && p.trade !== tradeFilter) return false;
      if (q) {
        const tradeText = p.trade ? tradeById(p.trade).label.toLowerCase() : "";
        const areaText = p.areaId ? areaLabel(p.areaId).toLowerCase() : "";
        const hay = `${p.authorName} ${p.artisanBusinessName ?? ""} ${tradeText} ${areaText} ${p.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [posts, roleFilter, tradeFilter, query]);

  // Featured visual stories drawn strictly from real photo posts, deduplicated by author
  const storyPosts = useMemo(() => {
    const seen = new Set<string>();
    const list: FeedPost[] = [];
    for (const p of posts) {
      if (!p.imageId || brokenImages[p.id]) continue;
      const key = p.artisanId ?? p.authorId ?? p.authorName;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(p);
      if (list.length >= 10) break;
    }
    return list;
  }, [posts, brokenImages]);

  // Verified artisans shown in the Facebook-style right-hand Contacts rail
  const verifiedPros = useMemo(() => {
    return state.artisans
      .filter((a) => a.verification.status === "verified" && a.id !== me?.id)
      .slice(0, 7);
  }, [state.artisans, me?.id]);

  const topTrades = useMemo(() => {
    const counts = new Map<Trade, number>();
    for (const p of posts) {
      if (p.trade) counts.set(p.trade, (counts.get(p.trade) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [posts]);

  useEffect(() => {
    if (activeStoryIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveStoryIndex(null);
      if (e.key === "ArrowRight") setActiveStoryIndex((idx) => (idx === null ? null : Math.min(storyPosts.length - 1, idx + 1)));
      if (e.key === "ArrowLeft") setActiveStoryIndex((idx) => (idx === null ? null : Math.max(0, idx - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeStoryIndex, storyPosts.length]);

  const visiblePosts = filtered.slice(0, visibleCount);
  const remaining = Math.max(0, filtered.length - visiblePosts.length);
  const activeStory = activeStoryIndex !== null ? storyPosts[activeStoryIndex] ?? null : null;
  const firstName = (me ? me.name : viewer?.name ?? "there").split(/\s+/)[0] || "there";

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const timer = window.setTimeout(() => AOS.refresh(), 80);
    return () => window.clearTimeout(timer);
  }, [visibleCount, roleFilter, tradeFilter, query, shuffleSeq]);

  function resetPagination() {
    setVisibleCount(PAGE_SIZE);
  }

  function clearAllFilters() {
    setTradeFilter("");
    setRoleFilter("all");
    setQuery("");
    resetPagination();
  }

  async function handlePickPhoto(file: File) {
    setComposeError(null);
    setUploading(true);
    try {
      const id = await uploadPhoto(file, { max: 1280 });
      setImageId(id);
    } catch (e) {
      setComposeError(e instanceof Error ? e.message : "Could not upload that photo.");
    } finally {
      setUploading(false);
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (trimmed.length < 3) {
      setComposeError("Write a few words to share with Sabihand.");
      return;
    }
    const check = containsContactInfo(trimmed);
    if (check.blocked) {
      setComposeError(check.reason);
      return;
    }

    setComposeError(null);
    setPosting(true);
    const res = await createFeedPost({
      body: trimmed,
      trade,
      areaId: areaId || undefined,
      imageId,
    });
    setPosting(false);
    if (res.error) {
      setComposeError(res.error);
      return;
    }
    setBody("");
    setImageId(null);
    setComposerOpen(false);
    showRefreshNotice("Post published");
    await triggerRefresh({ mode: "latest", scrollToTop: true, announce: false });
    router.refresh();
  }

  async function handleLike(postId: string) {
    if (!viewer) {
      router.push("/auth/sign-in?next=%2Ffeeds");
      return;
    }
    setPosts((cur) =>
      cur.map((p) =>
        p.id === postId
          ? { ...p, likedByMe: !p.likedByMe, likeCount: Math.max(0, p.likeCount + (p.likedByMe ? -1 : 1)) }
          : p,
      ),
    );
    const res = await toggleFeedLike(postId);
    if (res.error) {
      router.refresh();
    }
  }

  async function handleComment(postId: string) {
    if (!viewer) {
      router.push("/auth/sign-in?next=%2Ffeeds");
      return;
    }
    const draft = (commentText[postId] ?? "").trim();
    if (!draft) return;
    const check = containsContactInfo(draft);
    if (check.blocked) {
      setCommentError((prev) => ({ ...prev, [postId]: check.reason }));
      return;
    }
    setCommentError((prev) => ({ ...prev, [postId]: null }));
    setCommentBusy((prev) => ({ ...prev, [postId]: true }));
    const res = await addFeedComment(postId, draft);
    setCommentBusy((prev) => ({ ...prev, [postId]: false }));
    if (res.error) {
      setCommentError((prev) => ({ ...prev, [postId]: res.error }));
      return;
    }
    setCommentText((prev) => ({ ...prev, [postId]: "" }));
    setOpenComments((prev) => ({ ...prev, [postId]: true }));
    router.refresh();
  }

  async function handleDelete(postId: string) {
    setPosts((cur) => cur.filter((p) => p.id !== postId));
    const res = await deleteFeedPost(postId);
    if (res.error) {
      router.refresh();
    }
  }

  async function handleShare(p: FeedPost) {
    const targetUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${p.artisanId ? `/artisans/${p.artisanId}` : "/feeds"}`
        : "/feeds";
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: `${p.authorName} on Sabihand`,
          text: p.body.slice(0, 120),
          url: targetUrl,
        });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(targetUrl);
        setCopiedId(p.id);
        setTimeout(() => setCopiedId((cur) => (cur === p.id ? null : cur)), 1800);
      }
    } catch {
      /* User cancelled share sheet or clipboard blocked */
    }
  }

  function focusCommentBox(postId: string) {
    setOpenComments((prev) => ({ ...prev, [postId]: true }));
    setTimeout(() => commentInputRefs.current[postId]?.focus(), 40);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)_272px] lg:items-start">
      {/* Left Rail: Facebook-style Shortcuts & Trade Categories */}
      <aside className="hidden space-y-4 lg:sticky lg:top-24 lg:block">
        <nav aria-label="Feed shortcuts" className="space-y-1">
          {viewer ? (
            <Link
              href={me ? `/artisans/${me.id}` : "/account"}
              className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-white/[0.06]"
            >
              <Avatar
                name={me ? me.name : viewer.name}
                size={36}
                trade={me?.trade}
                photoId={me?.photoId}
                verified={me?.verification.status === "verified"}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-ink">{me ? me.businessName : viewer.name}</p>
                <p className="truncate text-xs text-muted">{me ? tradeById(me.trade).label : "Customer"}</p>
              </div>
            </Link>
          ) : (
            <div className="mb-2 rounded-2xl border border-line bg-solid p-4">
              <p className="font-display text-base font-extrabold text-ink">Sabihand Community</p>
              <p className="mt-1 text-xs leading-relaxed text-slate">
                See real craft updates across Nigeria and book verified pros with held payments.
              </p>
              <LinkButton href="/auth/sign-up" variant="gold" className="mt-3 !min-h-9 w-full !text-xs uppercase tracking-wide">
                Get started
              </LinkButton>
            </div>
          )}

          <button
            type="button"
            onClick={clearAllFilters}
            className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition ${
              roleFilter === "all" && !tradeFilter && !query
                ? "bg-white/[0.08] text-ink"
                : "text-slate hover:bg-white/[0.06] hover:text-ink"
            }`}
          >
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-trust/20 text-link">
              <Newspaper className="h-4 w-4" aria-hidden />
            </span>
            <span className="truncate">Community Feed</span>
          </button>

          <Link
            href="/artisans"
            className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-semibold text-slate transition hover:bg-white/[0.06] hover:text-ink"
          >
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-verified/15 text-verified">
              <Compass className="h-4 w-4" aria-hidden />
            </span>
            <span className="truncate">Verified Artisans</span>
          </Link>

          <Link
            href="/jobs"
            className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-semibold text-slate transition hover:bg-white/[0.06] hover:text-ink"
          >
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-gold/15 text-gold">
              <Briefcase className="h-4 w-4" aria-hidden />
            </span>
            <span className="truncate">{me ? "Open Jobs" : "Post an Open Job"}</span>
          </Link>

          {viewer && (
            <Link
              href="/chat"
              className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm font-semibold text-slate transition hover:bg-white/[0.06] hover:text-ink"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-trust/20 text-link">
                  <MessageSquare className="h-4 w-4" aria-hidden />
                </span>
                <span className="truncate">Messenger</span>
              </span>
              {unread.total > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-trust px-1.5 text-[11px] font-bold text-white tabular-nums">
                  {unread.total > 9 ? "9+" : unread.total}
                </span>
              )}
            </Link>
          )}

          <Link
            href={viewer ? "/account" : "/artisan/join"}
            className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-semibold text-slate transition hover:bg-white/[0.06] hover:text-ink"
          >
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-white/10 text-ink">
              <User className="h-4 w-4" aria-hidden />
            </span>
            <span className="truncate">{viewer ? "Account & Wallet" : "Join as Artisan"}</span>
          </Link>
        </nav>

        <div className="border-t border-line/70 pt-4">
          <div className="flex items-center justify-between px-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Browse trades</p>
            {tradeFilter && (
              <button
                type="button"
                onClick={() => {
                  setTradeFilter("");
                  resetPagination();
                }}
                className="text-xs font-bold text-link hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <select
            aria-label="Filter posts by trade"
            value={tradeFilter}
            onChange={(e) => {
              setTradeFilter(e.target.value as Trade | "");
              resetPagination();
            }}
            className="mt-2.5 w-full rounded-xl border border-line bg-solid px-3 py-2 text-sm font-semibold text-ink focus:border-trust"
          >
            <option value="">All trades ({posts.length})</option>
            {TRADES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </aside>

      {/* Center Column: Facebook Stories + Composer + Stream */}
      <div className="min-w-0 space-y-4">
        {/* Facebook-style What's on your mind? Composer */}
        {viewer ? (
          <section aria-label="Create a post" className="rounded-2xl border border-line bg-solid p-3.5 sm:p-4">
            <AnimatePresence mode="wait" initial={false}>
              {!composerOpen ? (
                <motion.div
                  key="composer-collapsed"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-3"
                >
                <div className="flex items-center gap-2.5">
                  <Avatar
                    name={me ? me.name : viewer.name}
                    size={40}
                    trade={me?.trade}
                    photoId={me?.photoId}
                    verified={me?.verification.status === "verified"}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => composerRef.current?.focus(), 40);
                    }}
                    className="flex min-h-10 flex-1 items-center rounded-full bg-white/[0.07] px-4 text-left text-sm text-slate transition hover:bg-white/[0.11] hover:text-ink"
                  >
                    {me
                      ? `What are you working on, ${firstName}?`
                      : `What's on your mind, ${firstName}?`}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1 border-t border-line/70 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => fileRef.current?.click(), 50);
                    }}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink sm:text-[13px]"
                  >
                    <ImagePlus className="h-4 w-4 text-verified" aria-hidden />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => composerRef.current?.focus(), 50);
                    }}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink sm:text-[13px]"
                  >
                    <Briefcase className="h-4 w-4 text-link" aria-hidden />
                    <span>Work update</span>
                  </button>
                  <Link
                    href="/jobs"
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink sm:text-[13px]"
                  >
                    <Compass className="h-4 w-4 text-gold" aria-hidden />
                    <span>{me ? "Find jobs" : "Post job"}</span>
                  </Link>
                </div>
                </motion.div>
              ) : (
                <motion.form
                  key="composer-expanded"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  onSubmit={handlePublish}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-line/70 pb-3">
                  <h2 className="text-base font-extrabold text-ink">Create post</h2>
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    aria-label="Close post composer"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-slate transition hover:bg-white/[0.14] hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  <Avatar
                    name={me ? me.name : viewer.name}
                    size={40}
                    trade={me?.trade}
                    photoId={me?.photoId}
                    verified={me?.verification.status === "verified"}
                  />
                  <div>
                    <p className="text-sm font-bold text-ink">{me ? me.businessName : viewer.name}</p>
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <Globe className="h-3 w-3" aria-hidden />
                      <span>Public · {me ? tradeById(me.trade).label : "Sabihand community"}</span>
                    </p>
                  </div>
                </div>

                <textarea
                  ref={composerRef}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={4}
                  maxLength={1500}
                  placeholder={
                    me
                      ? "Share a finished job, before-and-after photo, or craft tip..."
                      : `What's on your mind, ${firstName}? Ask for advice or shout out a great artisan...`
                  }
                  aria-label="Create a post"
                  className="w-full resize-none rounded-xl border border-line/80 bg-black/30 px-3.5 py-3 text-[15px] text-ink placeholder:text-muted focus:border-trust focus:outline-none"
                />

                {imageId && (
                  <div className="relative overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageSrc(imageId)} alt="Attached post preview" className="max-h-72 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImageId(null)}
                      aria-label="Remove attached photo"
                      className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/80 text-white hover:bg-alert"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void handlePickPhoto(f);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploading || posting}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-white/[0.05] px-3 text-xs font-bold text-ink transition hover:bg-white/10"
                  >
                    <ImagePlus className="h-4 w-4 text-verified" aria-hidden />
                    {uploading ? "Uploading..." : imageId ? "Change photo" : "Add photo"}
                  </button>

                  <select
                    aria-label="Tag a trade"
                    value={trade}
                    onChange={(e) => setTrade(e.target.value as Trade | "")}
                    className="min-h-9 rounded-xl border border-line bg-solid px-3 text-xs font-semibold text-slate"
                  >
                    <option value="">Trade tag (optional)</option>
                    {TRADES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="State"
                    value={stateId}
                    onChange={(e) => {
                      setStateId(e.target.value);
                      setAreaId("");
                    }}
                    className="min-h-9 rounded-xl border border-line bg-solid px-3 text-xs font-semibold text-slate"
                  >
                    <option value="">State (optional)</option>
                    {STATES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>

                  {stateId && (
                    <select
                      aria-label="Area"
                      value={areaId}
                      onChange={(e) => setAreaId(e.target.value)}
                      className="min-h-9 rounded-xl border border-line bg-solid px-3 text-xs font-semibold text-slate"
                    >
                      <option value="">Select LGA</option>
                      {areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <ErrorNote message={composeError} />

                <button
                  type="submit"
                  disabled={posting || uploading || !body.trim()}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-trust px-5 text-sm font-bold text-white transition hover:bg-[#1c43b8] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {posting ? "Posting..." : "Post"}
                </button>
                </motion.form>
              )}
            </AnimatePresence>
          </section>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-solid px-4 py-3.5 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ink sm:text-base">Join the conversation on Sabihand</p>
              <p className="text-xs text-slate sm:text-sm">Share finished work, follow local pros, and request protected quotes.</p>
            </div>
            <LinkButton href="/auth/sign-in?next=%2Ffeeds" variant="gold" className="!min-h-10 flex-none !px-5 !text-xs uppercase tracking-wide">
              Sign in
            </LinkButton>
          </div>
        )}

        {/* Facebook Stories / Craft Highlights Strip */}
        {(storyPosts.length > 0 || viewer) && (
          <section aria-label="Featured craft stories" className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
            {viewer && (
              <button
                type="button"
                onClick={() => {
                  setComposerOpen(true);
                  setTimeout(() => fileRef.current?.click(), 50);
                }}
                className="group relative flex h-[184px] w-[108px] flex-none flex-col overflow-hidden rounded-2xl border border-line bg-solid text-left transition hover:border-white/30 sm:h-[198px] sm:w-[116px]"
              >
                <div className="relative flex flex-1 items-center justify-center bg-gradient-to-br from-midnight via-midnight-2 to-trust/60">
                  <Avatar
                    name={me ? me.name : viewer.name}
                    size={52}
                    trade={me?.trade}
                    photoId={me?.photoId}
                  />
                </div>
                <div className="relative bg-solid px-2 pb-2.5 pt-5 text-center">
                  <span className="absolute -top-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full bg-trust text-white ring-4 ring-solid transition group-hover:scale-105">
                    <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden />
                  </span>
                  <span className="block text-xs font-bold leading-tight text-ink">Share work</span>
                </div>
              </button>
            )}

            {storyPosts.map((story, idx) => (
              <motion.button
                key={`story-${story.id}`}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => setActiveStoryIndex(idx)}
                className="group relative h-[184px] w-[108px] flex-none overflow-hidden rounded-2xl border border-line bg-black text-left transition hover:border-white/35 sm:h-[198px] sm:w-[116px]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageSrc(story.imageId!)}
                  alt={`Work by ${story.authorName}`}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenImages((prev) => ({ ...prev, [story.id]: true }))}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/45" />
                <span className="absolute left-2.5 top-2.5 inline-flex rounded-full ring-2 ring-trust">
                  <Avatar
                    name={story.authorName}
                    size={32}
                    trade={story.trade}
                    photoId={story.artisanPhotoId}
                  />
                </span>
                <div className="absolute inset-x-2.5 bottom-2.5">
                  <p className="line-clamp-2 text-xs font-bold leading-snug text-white">
                    {story.artisanBusinessName ?? story.authorName}
                  </p>
                  {story.trade && (
                    <p className="mt-0.5 truncate text-[10px] font-medium text-white/75">
                      {tradeById(story.trade).label}
                    </p>
                  )}
                </div>
              </motion.button>
            ))}
          </section>
        )}

        {/* Search & Stream Filter Bar */}
        <div className="rounded-2xl border border-line bg-solid p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex min-w-[200px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  resetPagination();
                }}
                placeholder="Search feed"
                aria-label="Search Sabihand feeds"
                className="h-10 w-full rounded-full bg-white/[0.06] pl-9 pr-9 text-sm text-ink placeholder:text-muted focus:bg-white/[0.09] focus:outline-none focus:ring-1 focus:ring-trust"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    resetPagination();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-white/10 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>

            <div role="tablist" className="flex flex-1 gap-1 rounded-full bg-white/[0.05] p-1 sm:flex-none">
              {(
                [
                  ["all", "All"],
                  ["artisan", "Artisans"],
                  ["customer", "Customers"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={roleFilter === id}
                  onClick={() => {
                    setRoleFilter(id);
                    resetPagination();
                  }}
                  className={`relative flex-1 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition active:scale-95 sm:flex-none ${
                    roleFilter === id ? "text-white" : "text-slate hover:text-ink"
                  }`}
                >
                  {roleFilter === id && (
                    <motion.span
                      layoutId="feed-role-pill"
                      transition={{ type: "spring", stiffness: 440, damping: 34 }}
                      aria-hidden
                      className="absolute inset-0 rounded-full bg-trust"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label="Feed ranking" className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.05] p-0.5">
                {(
                  [
                    ["for-you", "For you"],
                    ["latest", "Latest"],
                    ["top", "Top"],
                  ] as const
                ).map(([id, label]) => {
                  const activeMode = sortMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={activeMode}
                      onClick={() => void triggerRefresh({ mode: id, scrollToTop: false, announce: true })}
                      className={`relative whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold transition active:scale-95 ${
                        activeMode ? "text-midnight" : "text-slate hover:text-ink"
                      }`}
                    >
                      {activeMode && (
                        <motion.span
                          layoutId="feed-sort-pill"
                          transition={{ type: "spring", stiffness: 460, damping: 34 }}
                          aria-hidden
                          className="absolute inset-0 rounded-full bg-gold"
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>

              <select
                aria-label="Filter by trade"
                value={tradeFilter}
                onChange={(e) => {
                  setTradeFilter(e.target.value as Trade | "");
                  resetPagination();
                }}
                className="min-h-8 rounded-xl border border-line bg-black/30 px-2.5 text-xs font-semibold text-ink lg:hidden"
              >
                <option value="">All trades</option>
                {TRADES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="tabular-nums">
                {filtered.length === posts.length ? `${posts.length} posts` : `${filtered.length} matching`}
              </span>

              {(tradeFilter || roleFilter !== "all" || query) && (
                <button type="button" onClick={clearAllFilters} className="font-bold text-link hover:underline">
                  Clear
                </button>
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                disabled={refreshing}
                onClick={() => void triggerRefresh({ mode: sortMode, scrollToTop: false, announce: true })}
                aria-label="Refresh feed"
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.05] px-3 text-[11px] font-bold text-ink transition hover:border-white/25 hover:bg-white/[0.1] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-gold ${refreshing ? "animate-spin" : ""}`} aria-hidden />
                <span>{refreshing ? "Refreshing" : "Refresh"}</span>
              </motion.button>
            </div>
          </div>
        </div>

        {/* Floating Live Refresh Toast */}
        <AnimatePresence>
          {refreshNotice && (
            <motion.div
              key={refreshNotice}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: -14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.94 }}
              transition={{ type: "spring", stiffness: 460, damping: 32 }}
              className="pointer-events-none fixed left-1/2 top-[76px] z-30 -translate-x-1/2 rounded-full border border-white/[0.14] bg-[#141416]/95 px-4 py-1.5 text-xs font-bold text-ink shadow-[0_14px_34px_-6px_rgba(0,0,0,0.92)] backdrop-blur-2xl"
            >
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
                {refreshNotice}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Feed Stream */}
        {!config.dataAvailable && posts.length === 0 ? (
          <div className="rounded-2xl border border-line bg-solid p-8 text-center">
            <p className="font-bold text-ink">No posts to show right now</p>
            <p className="mt-1 text-sm text-slate">We could not load recent posts at the moment. Please refresh shortly.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-line bg-solid p-8 text-center">
            <p className="text-lg font-extrabold text-ink">No posts match this filter yet</p>
            <p className="mt-1 text-sm text-slate">Try another search term or switch back to all trades.</p>
          </div>
        ) : (
          <motion.div
            key={`${sortMode}-${shuffleSeq}`}
            initial={shuffleSeq > 0 ? { opacity: 0.68, y: 10 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={`space-y-4 transition-opacity duration-200 ${refreshing ? "opacity-65" : "opacity-100"}`}
          >
            {visiblePosts.map((p, idx) => {
              const showComments = Boolean(openComments[p.id]);
              const isExpanded = Boolean(expandedText[p.id]);
              const { preview, truncated } = truncateAtWord(p.body, COLLAPSE_AT);
              const isMine = Boolean(viewer && (viewer.id === p.authorId || viewer.isAdmin));
              const hasPhoto = Boolean(p.imageId && !brokenImages[p.id]);
              const metaParts = [
                p.trade ? tradeById(p.trade).label : p.authorRole === "artisan" ? "Artisan" : "Customer",
                p.areaId ? areaLabel(p.areaId) : null,
                timeAgo(p.createdAt),
              ].filter(Boolean);

              return (
                <article
                  key={p.id}
                  {...(idx >= 3 ? { "data-aos": "fade-up", "data-aos-offset": "36", "data-aos-duration": "520" } : {})}
                  className="overflow-hidden rounded-2xl border border-line bg-solid transition-colors duration-200 hover:border-white/20"
                >
                  {/* Facebook Post Header */}
                  <div className="flex items-start justify-between gap-3 px-4 pt-3.5 sm:px-4">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar
                        name={p.authorName}
                        size={40}
                        trade={p.trade}
                        photoId={p.artisanPhotoId}
                        verified={p.artisanVerified}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {p.artisanId ? (
                            <Link href={`/artisans/${p.artisanId}`} className="truncate text-[15px] font-bold text-ink hover:underline">
                              {p.authorName}
                            </Link>
                          ) : (
                            <span className="truncate text-[15px] font-bold text-ink">{p.authorName}</span>
                          )}
                          {p.artisanVerified && (
                            <BadgeCheck className="h-4 w-4 flex-none text-link" aria-label="Verified artisan" />
                          )}
                        </div>
                        <p className="flex items-center gap-1 truncate text-xs text-muted">
                          <span className="truncate">{metaParts.join(" · ")}</span>
                          <span aria-hidden>·</span>
                          <Globe className="h-3 w-3 flex-none" aria-hidden />
                        </p>
                      </div>
                    </div>

                    {isMine && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        aria-label="Delete post"
                        className="inline-flex h-9 w-9 flex-none items-center justify-center rounded-full text-muted transition hover:bg-alert-soft hover:text-alert"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Facebook Post Copy */}
                  <div className="px-4 py-2.5 text-[15px] leading-relaxed text-ink">
                    <p className="whitespace-pre-wrap break-words">
                      {isExpanded || !truncated ? p.body : preview}
                      {!isExpanded && truncated && (
                        <>
                          {"… "}
                          <button
                            type="button"
                            onClick={() => setExpandedText((prev) => ({ ...prev, [p.id]: true }))}
                            className="font-bold text-slate hover:text-ink hover:underline"
                          >
                            See more
                          </button>
                        </>
                      )}
                    </p>
                    {isExpanded && truncated && (
                      <button
                        type="button"
                        onClick={() => setExpandedText((prev) => ({ ...prev, [p.id]: false }))}
                        className="mt-1 text-xs font-bold text-slate hover:text-ink hover:underline"
                      >
                        See less
                      </button>
                    )}
                  </div>

                  {/* Full-bleed Photo + Clean Facebook Link Bar */}
                  {hasPhoto && p.imageId && (
                    <div className="border-y border-line/70 bg-black/50">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageSrc(p.imageId)}
                        alt={`Work showcase by ${p.authorName}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [p.id]: true }))}
                        className="aspect-[4/3] max-h-[460px] w-full object-cover"
                      />
                      {p.artisanId && (
                        <Link
                          href={`/artisans/${p.artisanId}`}
                          className="flex items-center justify-between gap-3 bg-white/[0.03] px-4 py-2.5 transition hover:bg-white/[0.06]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-bold text-ink">
                              {p.artisanBusinessName ?? p.authorName}
                            </span>
                            <span className="block truncate text-[11px] text-muted">
                              {p.trade ? tradeById(p.trade).label : "Verified artisan"}
                              {p.areaId ? ` · ${areaLabel(p.areaId)}` : ""} · View prices &amp; reviews
                            </span>
                          </span>
                          <span className="inline-flex flex-none items-center gap-1 rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-bold text-ink">
                            View pro
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                          </span>
                        </Link>
                      )}
                    </div>
                  )}

                  {/* Reactions & Comment Count Row */}
                  <div className="flex items-center justify-between px-4 py-2.5 text-xs text-muted">
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-trust text-white">
                        <ThumbsUp className="h-2.5 w-2.5 fill-white" aria-hidden />
                      </span>
                      <span>{p.likeCount}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: !showComments }))}
                      className="tabular-nums hover:text-ink hover:underline"
                    >
                      {p.comments.length === 1 ? "1 comment" : `${p.comments.length} comments`}
                    </button>
                  </div>

                  {/* Facebook Action Bar */}
                  <div className="mx-3 grid grid-cols-4 border-t border-line/70 py-1">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => void handleLike(p.id)}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
                        p.likedByMe ? "text-link" : "text-slate hover:bg-white/[0.06] hover:text-ink"
                      }`}
                    >
                      <motion.span
                        animate={p.likedByMe ? { scale: [1, 1.32, 1], rotate: [0, -12, 0] } : { scale: 1, rotate: 0 }}
                        transition={{ duration: 0.28 }}
                        className="inline-flex"
                      >
                        <ThumbsUp className={`h-4 w-4 ${p.likedByMe ? "fill-link text-link" : ""}`} aria-hidden />
                      </motion.span>
                      <span>Like</span>
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => focusCommentBox(p.id)}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      <span>Comment</span>
                    </motion.button>

                    {p.artisanId && p.artisanId !== me?.id ? (
                      <Link
                        href={`/artisans/${p.artisanId}#request`}
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-gold active:scale-95"
                      >
                        <Briefcase className="h-4 w-4" aria-hidden />
                        <span>Quote</span>
                      </Link>
                    ) : (
                      <Link
                        href="/jobs"
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink active:scale-95"
                      >
                        <Briefcase className="h-4 w-4" aria-hidden />
                        <span>Jobs</span>
                      </Link>
                    )}

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => void handleShare(p)}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold text-slate transition hover:bg-white/[0.06] hover:text-ink"
                    >
                      {copiedId === p.id ? (
                        <>
                          <Check className="h-4 w-4 text-verified" aria-hidden />
                          <span className="text-verified">Copied</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="h-4 w-4" aria-hidden />
                          <span>Share</span>
                        </>
                      )}
                    </motion.button>
                  </div>

                  {/* Facebook Comment Thread & Inline Reply Input */}
                  <AnimatePresence initial={false}>
                    {(showComments || p.comments.length > 0) && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-3 overflow-hidden border-t border-line/60 px-4 py-3"
                      >
                        {!showComments && p.comments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: true }))}
                            className="text-xs font-bold text-slate hover:text-ink hover:underline"
                          >
                            View more comments ({p.comments.length - 1})
                          </button>
                        )}

                        {p.comments.length > 0 && (
                          <ul className="space-y-2.5">
                            {(showComments ? p.comments : p.comments.slice(-1)).map((c) => (
                              <motion.li
                                key={c.id}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.18 }}
                                className="flex items-start gap-2"
                              >
                                <Avatar name={c.authorName} size={30} />
                              <div className="min-w-0 flex-1">
                                <div className="inline-block max-w-full rounded-2xl bg-white/[0.07] px-3.5 py-2 text-[13px]">
                                  {c.artisanId ? (
                                    <Link href={`/artisans/${c.artisanId}`} className="block font-bold text-ink hover:underline">
                                      {c.authorName}
                                    </Link>
                                  ) : (
                                    <span className="block font-bold text-ink">{c.authorName}</span>
                                  )}
                                  <p className="mt-0.5 whitespace-pre-wrap break-words text-slate">{c.body}</p>
                                </div>
                                <div className="mt-0.5 flex items-center gap-3 px-2 text-[11px] font-semibold text-muted">
                                  <span>{timeAgo(c.createdAt)}</span>
                                  {c.artisanId && (
                                    <Link href={`/artisans/${c.artisanId}`} className="hover:text-ink hover:underline">
                                      View profile
                                    </Link>
                                  )}
                                </div>
                              </div>
                            </motion.li>
                          ))}
                        </ul>
                      )}

                      {viewer && showComments && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleComment(p.id);
                          }}
                          className="space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <Avatar
                              name={me ? me.name : viewer.name}
                              size={30}
                              trade={me?.trade}
                              photoId={me?.photoId}
                            />
                            <div className="flex flex-1 items-center rounded-full bg-white/[0.07] pl-3.5 pr-1.5 focus-within:ring-1 focus-within:ring-trust">
                              <input
                                ref={(el) => {
                                  commentInputRefs.current[p.id] = el;
                                }}
                                value={commentText[p.id] ?? ""}
                                onChange={(e) => setCommentText((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                maxLength={600}
                                placeholder="Write a comment..."
                                aria-label="Write a comment"
                                className="h-9 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={commentBusy[p.id] || !(commentText[p.id] ?? "").trim()}
                                aria-label="Send comment"
                                className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-full bg-trust text-white transition hover:bg-[#1c43b8] disabled:opacity-40"
                              >
                                <Send className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <ErrorNote message={commentError[p.id] ?? null} />
                        </form>
                      )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </article>
              );
            })}

            {remaining > 0 && (
              <div className="pt-2 text-center">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  className="w-full sm:w-auto"
                >
                  See more posts ({remaining} remaining)
                </Button>
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Right Rail: Facebook-style Protection Notice, Verified Pros (Contacts) & Active Trades */}
      <aside className="hidden space-y-5 lg:sticky lg:top-24 lg:block">
        <div className="rounded-2xl border border-line bg-solid p-4">
          <div className="flex items-center gap-2 text-verified">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            <h2 className="text-sm font-extrabold text-ink">Sabihand Escrow</h2>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate">
            Keep quotes, messages, and payments inside Sabihand. Off-platform numbers stay blocked automatically.
          </p>
          <Link href="/jobs" className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-link hover:underline">
            {me ? "Browse open jobs" : "Post a protected job"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>

        {verifiedPros.length > 0 && (
          <div className="border-t border-line/70 pt-4">
            <div className="mb-2 flex items-center justify-between px-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted">Verified pros</h2>
              <Link href="/artisans" className="text-xs font-bold text-link hover:underline">
                See all
              </Link>
            </div>
            <ul className="space-y-0.5">
              {verifiedPros.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/artisans/${a.id}`}
                    className="flex items-center gap-2.5 rounded-xl px-2 py-2 transition hover:bg-white/[0.06]"
                  >
                    <Avatar
                      name={a.name}
                      size={34}
                      trade={a.trade}
                      photoId={a.photoId}
                      verified
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{a.businessName}</p>
                      <p className="truncate text-[11px] text-muted">
                        {tradeById(a.trade).label} · {a.areaIds[0] ? areaLabel(a.areaIds[0]) : "Nigeria"}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {topTrades.length > 0 && (
          <div className="border-t border-line/70 pt-4">
            <h2 className="mb-2 px-2 text-xs font-bold uppercase tracking-wider text-muted">Active trades today</h2>
            <ul className="space-y-0.5">
              {topTrades.map(([t, count]) => {
                const active = tradeFilter === t;
                return (
                  <li key={t}>
                    <button
                      type="button"
                      onClick={() => {
                        setTradeFilter(active ? "" : t);
                        resetPagination();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition ${
                        active ? "bg-trust text-white" : "text-slate hover:bg-white/[0.06] hover:text-ink"
                      }`}
                    >
                      <span className="truncate">{tradeById(t).plural}</span>
                      <span className={`flex-none tabular-nums text-xs ${active ? "text-white/80" : "text-muted"}`}>
                        {count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </aside>

      {/* Facebook Story Viewer Lightbox */}
      <AnimatePresence>
        {activeStory && activeStory.imageId && (
          <motion.div
            key="story-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Work showcase by ${activeStory.authorName}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 backdrop-blur-md sm:p-6"
            onClick={() => setActiveStoryIndex(null)}
          >
            <motion.div
              key="story-lightbox-card"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-line bg-solid shadow-2xl"
            >
            {/* Top Story Progress Bar & Author */}
            <div className="absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 via-black/40 to-transparent p-3.5">
              <div className="mb-2.5 flex gap-1">
                {storyPosts.map((s, idx) => (
                  <span
                    key={s.id}
                    className={`h-0.5 flex-1 rounded-full ${idx <= (activeStoryIndex ?? 0) ? "bg-white" : "bg-white/30"}`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={activeStory.authorName}
                    size={34}
                    trade={activeStory.trade}
                    photoId={activeStory.artisanPhotoId}
                    verified={activeStory.artisanVerified}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{activeStory.artisanBusinessName ?? activeStory.authorName}</p>
                    <p className="truncate text-[11px] text-white/75">
                      {activeStory.trade ? tradeById(activeStory.trade).label : "Showcase"} · {timeAgo(activeStory.createdAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveStoryIndex(null)}
                  aria-label="Close story"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/80"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Image */}
            <div className="relative bg-black">
              <AnimatePresence mode="wait" initial={false}>
                <motion.img
                  key={activeStory.id}
                  src={imageSrc(activeStory.imageId)}
                  alt={activeStory.authorName}
                  referrerPolicy="no-referrer"
                  initial={{ opacity: 0.3, scale: 1.02 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.3, scale: 0.98 }}
                  transition={{ duration: 0.22 }}
                  className="aspect-[4/5] max-h-[64vh] w-full object-cover"
                />
              </AnimatePresence>
              {activeStoryIndex !== null && activeStoryIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveStoryIndex(activeStoryIndex - 1)}
                  aria-label="Previous story"
                  className="absolute left-2.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              {activeStoryIndex !== null && activeStoryIndex < storyPosts.length - 1 && (
                <button
                  type="button"
                  onClick={() => setActiveStoryIndex(activeStoryIndex + 1)}
                  aria-label="Next story"
                  className="absolute right-2.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>

            {/* Bottom Caption + Direct Booking CTA */}
            <div className="space-y-3 p-4">
              <p className="line-clamp-3 text-sm leading-relaxed text-slate">{activeStory.body}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleLike(activeStory.id)}
                  className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition ${
                    activeStory.likedByMe
                      ? "border-trust/60 bg-trust/15 text-link"
                      : "border-line bg-white/[0.05] text-slate hover:text-ink"
                  }`}
                >
                  <ThumbsUp className={`h-4 w-4 ${activeStory.likedByMe ? "fill-link" : ""}`} aria-hidden />
                  <span className="tabular-nums">{activeStory.likeCount}</span>
                </button>
                {activeStory.artisanId && (
                  <Link
                    href={`/artisans/${activeStory.artisanId}`}
                    onClick={() => setActiveStoryIndex(null)}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-trust px-4 text-xs font-bold text-white transition hover:bg-[#1c43b8]"
                  >
                    View artisan &amp; prices
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                )}
              </div>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

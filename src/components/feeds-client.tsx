"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Check,
  Compass,
  Heart,
  ImagePlus,
  MessageCircle,
  MessageSquare,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { areaLabel, STATES, areasInState, tradeById, TRADES } from "@/lib/catalog";
import { containsContactInfo } from "@/lib/contact-guard";
import { imageSrc } from "@/lib/image-src";
import { uploadPhoto } from "@/lib/resize-image";
import { useStore } from "@/lib/store";
import type { FeedPost, Trade } from "@/lib/types";
import { addFeedComment, createFeedPost, deleteFeedPost, toggleFeedLike } from "@/server/v2-actions";
import { Avatar } from "./artisan-card";
import { Button, Card, ErrorNote, LinkButton } from "./ui";

const PAGE_SIZE = 20;
const COLLAPSE_AT = 185;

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

export function FeedsClient({ initialPosts, initialCompose = false }: { initialPosts: FeedPost[]; initialCompose?: boolean }) {
  const { viewer, me, config } = useStore();
  const router = useRouter();

  const [posts, setPosts] = useState<FeedPost[]>(initialPosts);
  const [roleFilter, setRoleFilter] = useState<"all" | "artisan" | "customer">("all");
  const [tradeFilter, setTradeFilter] = useState<Trade | "">("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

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

  // Sync fresh server posts after router.refresh()
  const [prevInitial, setPrevInitial] = useState(initialPosts);
  if (initialPosts !== prevInitial) {
    setPrevInitial(initialPosts);
    setPosts(initialPosts);
  }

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

  const topTrades = useMemo(() => {
    const counts = new Map<Trade, number>();
    for (const p of posts) {
      if (p.trade) counts.set(p.trade, (counts.get(p.trade) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [posts]);

  const visiblePosts = filtered.slice(0, visibleCount);
  const remaining = Math.max(0, filtered.length - visiblePosts.length);

  function resetPagination() {
    setVisibleCount(PAGE_SIZE);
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

  return (
    <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)_272px] lg:items-start">
      {/* Left Rail: Identity & Filters */}
      <aside className="hidden space-y-4 lg:sticky lg:top-24 lg:block">
        <Card className="p-5">
          {viewer ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Avatar
                  name={me ? me.name : viewer.name}
                  size={48}
                  trade={me?.trade}
                  photoId={me?.photoId}
                  verified={me?.verification.status === "verified"}
                />
                <div className="min-w-0">
                  <p className="truncate font-extrabold text-ink">{me ? me.businessName : viewer.name}</p>
                  <p className="truncate text-xs text-muted">
                    {me ? `${tradeById(me.trade).label} · Artisan` : "Customer account"}
                  </p>
                </div>
              </div>
              <div className="grid gap-1.5 border-t border-line pt-3 text-sm font-semibold">
                <Link href="/account" className="flex items-center justify-between rounded-xl px-2.5 py-2 text-slate transition hover:bg-white/5 hover:text-ink">
                  <span>Account &amp; overview</span>
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <Link href="/jobs" className="flex items-center justify-between rounded-xl px-2.5 py-2 text-slate transition hover:bg-white/5 hover:text-ink">
                  <span>{me ? "Browse open jobs" : "Post an open job"}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                {me && (
                  <Link href={`/artisans/${me.id}`} className="flex items-center justify-between rounded-xl px-2.5 py-2 text-slate transition hover:bg-white/5 hover:text-ink">
                    <span>Public profile</span>
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="font-display text-lg font-extrabold">Sabihand Network</p>
              <p className="text-sm text-slate">Follow verified craft updates across Nigeria, compare work quality, and book safely with held payments.</p>
              <LinkButton href="/auth/sign-up" variant="gold" className="w-full">Get started</LinkButton>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-widest text-muted">Filter by trade</p>
            {tradeFilter && (
              <button
                type="button"
                onClick={() => {
                  setTradeFilter("");
                  resetPagination();
                }}
                className="text-xs font-bold text-gold hover:underline"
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
            className="mt-3 w-full rounded-2xl border border-line bg-solid px-3 py-2.5 text-sm font-semibold text-ink focus:border-trust"
          >
            <option value="">All trades ({posts.length})</option>
            {TRADES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </Card>
      </aside>

      {/* Center Column: LinkedIn-Style Search, Composer & Feed */}
      <div className="min-w-0 space-y-4">
        {/* Top LinkedIn-style Search + Quick Chat Strip */}
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2.5 backdrop-blur-xl">
          <Avatar
            name={me ? me.name : viewer ? viewer.name : "Sabihand"}
            size={36}
            trade={me?.trade}
            photoId={me?.photoId}
            verified={me?.verification.status === "verified"}
          />
          <label className="relative flex flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPagination();
              }}
              placeholder="Search posts, artisans, areas, or trades..."
              aria-label="Search Sabihand feeds"
              className="h-10 w-full rounded-full border border-line bg-solid/90 pl-9 pr-9 text-sm text-ink placeholder:text-muted focus:border-trust focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  resetPagination();
                }}
                aria-label="Clear search"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-white/10 hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
          <Link
            href={viewer ? "/chat" : "/artisans"}
            aria-label={viewer ? "Open chat messages" : "Find artisans"}
            className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-full border border-line bg-white/5 text-slate transition hover:border-white/30 hover:text-ink"
          >
            {viewer ? <MessageSquare className="h-4 w-4" aria-hidden /> : <Compass className="h-4 w-4" aria-hidden />}
          </Link>
        </div>

        {/* Start a Post / Composer */}
        {viewer ? (
          <Card className="p-4 sm:p-5">
            {!composerOpen ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Avatar name={me ? me.name : viewer.name} size={42} trade={me?.trade} photoId={me?.photoId} verified={me?.verification.status === "verified"} />
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => composerRef.current?.focus(), 40);
                    }}
                    className="flex min-h-11 flex-1 items-center rounded-full border border-line bg-solid/75 px-4 text-left text-sm font-medium text-muted transition hover:border-white/30 hover:text-ink"
                  >
                    {me ? "Share a finished job, before-and-after, or trade tip..." : "Start a post — ask for advice or recommend an artisan..."}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 border-t border-line pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => fileRef.current?.click(), 50);
                    }}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                  >
                    <ImagePlus className="h-4 w-4 text-gold" aria-hidden />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => composerRef.current?.focus(), 50);
                    }}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                  >
                    <Briefcase className="h-4 w-4 text-trust" aria-hidden />
                    <span>Work update</span>
                  </button>
                  <Link
                    href="/jobs"
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                  >
                    <Compass className="h-4 w-4 text-verified" aria-hidden />
                    <span>{me ? "Find jobs" : "Post job"}</span>
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePublish} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={me ? me.name : viewer.name} size={40} trade={me?.trade} photoId={me?.photoId} verified={me?.verification.status === "verified"} />
                    <div>
                      <p className="text-sm font-extrabold text-ink">{me ? me.businessName : viewer.name}</p>
                      <p className="text-xs text-muted">{me ? `${tradeById(me.trade).label} · Public post` : "Posting to Sabihand Feeds"}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    aria-label="Collapse post composer"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/10 hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <textarea
                  ref={composerRef}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={4}
                  maxLength={1500}
                  placeholder={me ? "Share a finished job, before-and-after, or trade tip..." : "Ask for advice, share a project update, or recommend great craftsmanship..."}
                  aria-label="Create a post"
                  className="w-full resize-none rounded-2xl border border-line bg-solid/80 px-4 py-3 text-[15px] text-ink placeholder:text-muted focus:border-trust focus:outline-none"
                />

                {imageId && (
                  <div className="relative overflow-hidden rounded-2xl border border-line">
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

                <div className="flex flex-wrap items-center gap-2 pt-1">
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
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-white/5 px-3.5 text-xs font-bold text-ink transition hover:border-white/30"
                  >
                    <ImagePlus className="h-4 w-4 text-gold" aria-hidden />
                    {uploading ? "Uploading..." : imageId ? "Change photo" : "Photo"}
                  </button>

                  <select
                    aria-label="Tag a trade"
                    value={trade}
                    onChange={(e) => setTrade(e.target.value as Trade | "")}
                    className="min-h-9 rounded-full border border-line bg-solid px-3 text-xs font-bold text-slate"
                  >
                    <option value="">Trade tag (optional)</option>
                    {TRADES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>

                  <select
                    aria-label="State"
                    value={stateId}
                    onChange={(e) => {
                      setStateId(e.target.value);
                      setAreaId("");
                    }}
                    className="min-h-9 rounded-full border border-line bg-solid px-3 text-xs font-bold text-slate"
                  >
                    <option value="">State (optional)</option>
                    {STATES.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>

                  {stateId && (
                    <select
                      aria-label="Area"
                      value={areaId}
                      onChange={(e) => setAreaId(e.target.value)}
                      className="min-h-9 rounded-full border border-line bg-solid px-3 text-xs font-bold text-slate"
                    >
                      <option value="">Select LGA</option>
                      {areas.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  )}

                  <Button type="submit" variant="gold" disabled={posting || uploading || !body.trim()} className="ml-auto !min-h-9 !px-5 !text-xs uppercase tracking-wide">
                    {posting ? "Posting..." : "Post"}
                  </Button>
                </div>
                <ErrorNote message={composeError} />
              </form>
            )}
          </Card>
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink sm:text-base">Join the conversation on Sabihand</p>
              <p className="text-xs text-slate sm:text-sm">Share finished work, follow local tradespeople, and request verified quotes.</p>
            </div>
            <LinkButton href="/auth/sign-in?next=%2Ffeeds" variant="gold" className="!min-h-10 !px-5 !text-xs uppercase tracking-wide">
              Sign in
            </LinkButton>
          </Card>
        )}

        {/* Role filter tabs + mobile trade dropdown */}
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" className="flex flex-1 gap-1 rounded-full border border-line bg-white/5 p-1">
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
                className={`flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide transition ${roleFilter === id ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by trade"
            value={tradeFilter}
            onChange={(e) => {
              setTradeFilter(e.target.value as Trade | "");
              resetPagination();
            }}
            className="min-h-10 w-full rounded-full border border-line bg-surface px-4 text-xs font-bold text-ink lg:hidden"
          >
            <option value="">All trades</option>
            {TRADES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>

        {/* Subtle status strip showing active stream count */}
        <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted">
          <span>
            {filtered.length === posts.length
              ? `${posts.length} community updates`
              : `${filtered.length} matching updates`}
          </span>
          {(tradeFilter || roleFilter !== "all" || query) && (
            <button
              type="button"
              onClick={() => {
                setTradeFilter("");
                setRoleFilter("all");
                setQuery("");
                resetPagination();
              }}
              className="text-gold hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Feed Stream */}
        {!config.dataAvailable && posts.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="font-bold">No posts to show right now</p>
            <p className="mt-1 text-sm text-slate">We could not load recent posts at the moment. Please refresh shortly.</p>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-lg font-extrabold">No posts match this filter yet</p>
            <p className="mt-1 text-sm text-slate">Try another search term or switch back to all trades.</p>
          </Card>
        ) : (
          <div className="space-y-4">
            {visiblePosts.map((p) => {
              const showComments = Boolean(openComments[p.id]);
              const isExpanded = Boolean(expandedText[p.id]);
              const { preview, truncated } = truncateAtWord(p.body, COLLAPSE_AT);
              const isMine = Boolean(viewer && (viewer.id === p.authorId || viewer.isAdmin));
              const hasPhoto = Boolean(p.imageId && !brokenImages[p.id]);
              const metaParts = [
                p.authorRole === "artisan" ? "Artisan" : "Customer",
                p.trade ? tradeById(p.trade).label : null,
                p.areaId ? areaLabel(p.areaId) : null,
                timeAgo(p.createdAt),
              ].filter(Boolean);

              return (
                <article key={p.id} className="overflow-hidden rounded-2xl border border-line bg-surface backdrop-blur-xl">
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        name={p.authorName}
                        size={44}
                        trade={p.trade}
                        photoId={p.artisanPhotoId}
                        verified={p.artisanVerified}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {p.artisanId ? (
                            <Link href={`/artisans/${p.artisanId}`} className="truncate text-[15px] font-extrabold text-ink hover:text-gold">
                              {p.authorName}
                            </Link>
                          ) : (
                            <span className="truncate text-[15px] font-extrabold text-ink">{p.authorName}</span>
                          )}
                          {p.artisanVerified && <BadgeCheck className="h-4 w-4 flex-none text-verified" aria-label="Verified artisan" />}
                        </div>
                        <p className="truncate text-xs font-medium text-muted">{metaParts.join(" · ")}</p>
                      </div>
                    </div>

                    {isMine && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        aria-label="Delete post"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-alert-soft hover:text-alert"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Post Text with LinkedIn-style ...more truncation */}
                  <div className="px-4 py-3 text-[15px] leading-relaxed text-ink sm:px-5">
                    <p className="whitespace-pre-wrap break-words">
                      {isExpanded || !truncated ? p.body : preview}
                      {!isExpanded && truncated && (
                        <>
                          {"… "}
                          <button
                            type="button"
                            onClick={() => setExpandedText((prev) => ({ ...prev, [p.id]: true }))}
                            className="font-bold text-muted hover:text-ink"
                          >
                            more
                          </button>
                        </>
                      )}
                    </p>
                    {isExpanded && truncated && (
                      <button
                        type="button"
                        onClick={() => setExpandedText((prev) => ({ ...prev, [p.id]: false }))}
                        className="mt-1 text-xs font-bold text-muted hover:text-ink"
                      >
                        Show less
                      </button>
                    )}
                  </div>

                  {/* Full-bleed Photo + Optional LinkedIn-style Artisan Profile Strip */}
                  {hasPhoto && p.imageId && (
                    <div className="border-y border-line/70 bg-black/40">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageSrc(p.imageId)}
                        alt={`Work showcase by ${p.authorName}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [p.id]: true }))}
                        className="aspect-[4/3] max-h-[420px] w-full object-cover"
                      />
                      {p.artisanId && (
                        <Link
                          href={`/artisans/${p.artisanId}`}
                          className="flex items-center justify-between gap-3 bg-white/[0.03] px-4 py-2.5 transition hover:bg-white/[0.06] sm:px-5"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-extrabold text-ink">
                              {p.artisanBusinessName ?? p.authorName}
                            </span>
                            <span className="block truncate text-[11px] font-medium text-muted">
                              {p.trade ? tradeById(p.trade).label : "Verified craft"}
                              {p.areaId ? ` · ${areaLabel(p.areaId)}` : ""} · See services &amp; price ranges
                            </span>
                          </span>
                          <span className="inline-flex flex-none items-center gap-1 text-xs font-extrabold text-gold">
                            View profile
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                          </span>
                        </Link>
                      )}
                    </div>
                  )}

                  {/* Subtle Engagement Summary Line */}
                  <div className="flex items-center justify-between px-4 pt-2.5 text-xs font-medium text-muted sm:px-5">
                    <span>{p.likeCount === 1 ? "1 reaction" : `${p.likeCount} reactions`}</span>
                    <button
                      type="button"
                      onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: !showComments }))}
                      className="hover:text-ink hover:underline"
                    >
                      {p.comments.length === 1 ? "1 comment" : `${p.comments.length} comments`}
                    </button>
                  </div>

                  {/* 4-Button LinkedIn Action Bar */}
                  <div className="mt-2 grid grid-cols-4 border-t border-line px-1 py-1 sm:px-2">
                    <button
                      type="button"
                      onClick={() => void handleLike(p.id)}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition ${p.likedByMe ? "text-gold" : "text-slate hover:bg-white/5 hover:text-ink"}`}
                    >
                      <Heart className={`h-4 w-4 ${p.likedByMe ? "fill-gold text-gold" : ""}`} aria-hidden />
                      <span>Like</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: !showComments }))}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      <span>Comment</span>
                    </button>

                    {p.artisanId && p.artisanId !== me?.id ? (
                      <Link
                        href={`/artisans/${p.artisanId}#request`}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/5 hover:text-gold"
                      >
                        <Briefcase className="h-4 w-4" aria-hidden />
                        <span>Quote</span>
                      </Link>
                    ) : (
                      <Link
                        href="/jobs"
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                      >
                        <Briefcase className="h-4 w-4" aria-hidden />
                        <span>Jobs</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleShare(p)}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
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
                    </button>
                  </div>

                  {/* Comments Drawer */}
                  {(showComments || p.comments.length > 0) && (
                    <div className="space-y-3 border-t border-line/60 bg-white/[0.015] px-4 py-3 sm:px-5">
                      {p.comments.length > 0 && (
                        <ul className="space-y-2">
                          {(showComments ? p.comments : p.comments.slice(-1)).map((c) => (
                            <li key={c.id} className="rounded-2xl bg-white/[0.04] px-3.5 py-2.5 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                {c.artisanId ? (
                                  <Link href={`/artisans/${c.artisanId}`} className="font-bold text-ink hover:text-gold">
                                    {c.authorName}
                                  </Link>
                                ) : (
                                  <span className="font-bold text-ink">{c.authorName}</span>
                                )}
                                <span className="text-[11px] text-muted">{timeAgo(c.createdAt)}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap break-words text-slate">{c.body}</p>
                            </li>
                          ))}
                          {!showComments && p.comments.length > 1 && (
                            <li>
                              <button
                                type="button"
                                onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: true }))}
                                className="text-xs font-bold text-link hover:underline"
                              >
                                View all {p.comments.length} comments
                              </button>
                            </li>
                          )}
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
                            <input
                              value={commentText[p.id] ?? ""}
                              onChange={(e) => setCommentText((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              maxLength={600}
                              placeholder="Write a comment..."
                              aria-label="Write a comment"
                              className="min-h-10 flex-1 rounded-full border border-line bg-solid px-4 text-sm text-ink placeholder:text-muted focus:border-trust focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={commentBusy[p.id] || !(commentText[p.id] ?? "").trim()}
                              aria-label="Send comment"
                              className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-full bg-gold text-midnight transition hover:brightness-95 disabled:opacity-50"
                            >
                              <Send className="h-4 w-4" />
                            </button>
                          </div>
                          <ErrorNote message={commentError[p.id] ?? null} />
                        </form>
                      )}
                    </div>
                  )}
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
                  Show more posts ({remaining} remaining)
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Rail: Safety, Quick Actions & Trending Trades */}
      <aside className="hidden space-y-4 lg:sticky lg:top-24 lg:block">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-gold">
            <ShieldCheck className="h-5 w-5" aria-hidden />
            <h2 className="font-display text-base font-extrabold text-ink">Protected on Sabihand</h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate">
            Keep quotes, chat, and payments inside Sabihand. Phone numbers and external handles stay blocked automatically so your money stays protected until the job is confirmed.
          </p>
        </Card>

        {topTrades.length > 0 && (
          <Card className="p-5">
            <h2 className="font-display text-base font-extrabold text-ink">Active trades today</h2>
            <ul className="mt-3 space-y-1">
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
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition ${active ? "bg-white text-midnight" : "text-slate hover:bg-white/5 hover:text-ink"}`}
                    >
                      <span className="truncate">{tradeById(t).plural}</span>
                      <span className={`flex-none whitespace-nowrap tabular-nums text-xs ${active ? "text-midnight/80" : "text-muted"}`}>
                        {count} posts
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        <Card className="space-y-3 p-5">
          <h2 className="font-display text-base font-extrabold">Quick actions</h2>
          <LinkButton href="/jobs" variant="gold" className="w-full !text-sm">
            <Briefcase className="h-4 w-4" aria-hidden />
            {me ? "Browse open jobs" : "Post an open job"}
          </LinkButton>
          {!me && (
            <LinkButton href="/artisans" variant="ghost" className="w-full !text-sm">
              <Compass className="h-4 w-4" aria-hidden />
              Find an artisan
            </LinkButton>
          )}
        </Card>
      </aside>
    </div>
  );
}

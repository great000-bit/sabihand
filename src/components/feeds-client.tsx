"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Compass,
  Heart,
  ImagePlus,
  MessageCircle,
  Send,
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

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diff / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

export function FeedsClient({ initialPosts }: { initialPosts: FeedPost[] }) {
  const { viewer, me, config } = useStore();
  const router = useRouter();

  const [posts, setPosts] = useState<FeedPost[]>(initialPosts);
  const [roleFilter, setRoleFilter] = useState<"all" | "artisan" | "customer">("all");
  const [tradeFilter, setTradeFilter] = useState<Trade | "">("");

  // Composer state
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
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("compose") === "1") {
      composerRef.current?.focus();
      composerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  // Per-post comment & expanded states
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [commentError, setCommentError] = useState<Record<string, string | null>>({});
  const [commentBusy, setCommentBusy] = useState<Record<string, boolean>>({});

  // Sync fresh server posts after router.refresh()
  const [prevInitial, setPrevInitial] = useState(initialPosts);
  if (initialPosts !== prevInitial) {
    setPrevInitial(initialPosts);
    setPosts(initialPosts);
  }

  const areas = stateId ? areasInState(stateId) : [];

  const filtered = posts.filter((p) => {
    if (roleFilter !== "all" && p.authorRole !== roleFilter) return false;
    if (tradeFilter && p.trade !== tradeFilter) return false;
    return true;
  });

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
              <div className="grid gap-2 border-t border-line pt-3 text-sm font-semibold">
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
              <p className="font-display text-lg font-extrabold">Join Sabihand</p>
              <p className="text-sm text-slate">Share work updates, browse verified trades, and book safely with held payments.</p>
              <LinkButton href="/auth/sign-up" variant="gold" className="w-full">Get started</LinkButton>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <p className="text-xs font-extrabold uppercase tracking-widest text-muted">Filter by trade</p>
          <select
            aria-label="Filter posts by trade"
            value={tradeFilter}
            onChange={(e) => setTradeFilter(e.target.value as Trade | "")}
            className="mt-3 w-full rounded-2xl border border-line bg-solid px-3 py-2.5 text-sm font-semibold text-ink focus:border-trust"
          >
            <option value="">All trades</option>
            {TRADES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </Card>
      </aside>

      {/* Center Column: Composer & Stream */}
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold sm:text-4xl">Sabihand Feeds</h1>
            <p className="mt-1 text-sm text-slate">Recent work, local tips, and community updates from artisans and customers.</p>
          </div>
          <div className="flex items-center gap-2 lg:hidden">
            <select
              aria-label="Filter by trade"
              value={tradeFilter}
              onChange={(e) => setTradeFilter(e.target.value as Trade | "")}
              className="min-h-10 rounded-full border border-line bg-surface px-3.5 text-xs font-bold text-ink"
            >
              <option value="">All trades</option>
              {TRADES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Post Composer */}
        {viewer ? (
          <Card className="p-5">
            <form onSubmit={handlePublish} className="space-y-3">
              <div className="flex items-start gap-3">
                <Avatar name={me ? me.name : viewer.name} size={44} trade={me?.trade} photoId={me?.photoId} verified={me?.verification.status === "verified"} />
                <textarea
                  ref={composerRef}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={3}
                  maxLength={1500}
                  placeholder={me ? "Share a finished job, before-and-after, or trade tip..." : "Ask for advice, share a project update, or recommend great craftsmanship..."}
                  aria-label="Create a post"
                  className="w-full resize-none rounded-2xl border border-line bg-solid/80 px-4 py-3 text-[15px] text-ink placeholder:text-muted focus:border-trust focus:outline-none"
                />
              </div>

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
          </Card>
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="font-bold text-ink">Sign in to share posts and reply</p>
              <p className="text-sm text-slate">Both artisans and customers can showcase work or ask for recommendations.</p>
            </div>
            <LinkButton href="/auth/sign-in?next=%2Ffeeds" variant="gold" className="!min-h-10 !px-5 !text-sm">Sign in</LinkButton>
          </Card>
        )}

        {/* Role filter tabs */}
        <div role="tablist" className="flex gap-1.5 rounded-full border border-line bg-white/5 p-1">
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
              onClick={() => setRoleFilter(id)}
              className={`flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide transition ${roleFilter === id ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Feed Stream */}
        {!config.dataAvailable ? (
          <Card className="p-8 text-center">
            <p className="font-bold">No posts to show right now</p>
            <p className="mt-1 text-sm text-slate">We could not load recent posts at the moment. Please refresh shortly.</p>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-lg font-extrabold">No posts match this filter yet</p>
            <p className="mt-1 text-sm text-slate">Be the first to share a finished job, tip, or project question.</p>
          </Card>
        ) : (
          <div className="space-y-4">
            {filtered.map((p) => {
              const showComments = Boolean(openComments[p.id]);
              const isMine = Boolean(viewer && (viewer.id === p.authorId || viewer.isAdmin));
              const metaParts = [
                p.authorRole === "artisan" ? "Artisan" : "Customer",
                p.trade ? tradeById(p.trade).label : null,
                p.areaId ? areaLabel(p.areaId) : null,
                timeAgo(p.createdAt),
              ].filter(Boolean);

              return (
                <Card key={p.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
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
                            <Link href={`/artisans/${p.artisanId}`} className="truncate font-extrabold text-ink hover:text-gold">
                              {p.authorName}
                            </Link>
                          ) : (
                            <span className="truncate font-extrabold text-ink">{p.authorName}</span>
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
                        className="rounded-full p-2 text-muted transition hover:bg-alert-soft hover:text-alert"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{p.body}</p>

                  {p.imageId && (
                    <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-black/40">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imageSrc(p.imageId)} alt={`Photo posted by ${p.authorName}`} className="max-h-[420px] w-full object-cover" loading="lazy" />
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => void handleLike(p.id)}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${p.likedByMe ? "bg-gold/15 text-gold" : "text-slate hover:bg-white/5 hover:text-ink"}`}
                    >
                      <Heart className={`h-4 w-4 ${p.likedByMe ? "fill-gold text-gold" : ""}`} aria-hidden />
                      <span className="tabular-nums">{p.likeCount}</span>
                      <span>{p.likeCount === 1 ? "Like" : "Likes"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: !showComments }))}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold text-slate transition hover:bg-white/5 hover:text-ink"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      <span className="tabular-nums">{p.comments.length}</span>
                      <span>{p.comments.length === 1 ? "Comment" : "Comments"}</span>
                    </button>

                    {p.artisanId && p.artisanId !== me?.id && (
                      <Link
                        href={`/artisans/${p.artisanId}`}
                        className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 px-3.5 text-xs font-bold text-ink transition hover:border-gold hover:text-gold"
                      >
                        Request quote
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    )}
                  </div>

                  {(showComments || p.comments.length > 0) && (
                    <div className="mt-3 space-y-3 border-t border-line/60 pt-3">
                      {p.comments.length > 0 && (
                        <ul className="space-y-2">
                          {(showComments ? p.comments : p.comments.slice(-2)).map((c) => (
                            <li key={c.id} className="rounded-2xl bg-white/[0.04] px-3.5 py-2.5 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-ink">{c.authorName}</span>
                                <span className="text-[11px] text-muted">{timeAgo(c.createdAt)}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap break-words text-slate">{c.body}</p>
                            </li>
                          ))}
                          {!showComments && p.comments.length > 2 && (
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
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Rail: Safety & Shortcuts */}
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

        <Card className="p-5 space-y-3">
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

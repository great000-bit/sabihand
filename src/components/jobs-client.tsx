"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Briefcase,
  CheckCircle2,
  MapPin,
  Plus,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { areaById, areaLabel, STATES, tradeById, TRADES } from "@/lib/catalog";
import { isOpen } from "@/lib/booking";
import { containsContactInfo } from "@/lib/contact-guard";
import { formatNaira, nairaToKobo } from "@/lib/money";
import { useStore } from "@/lib/store";
import type { OpenJob, Trade } from "@/lib/types";
import { acceptJobQuote, closeOpenJob, createOpenJob, submitJobQuote } from "@/server/v2-actions";
import { Avatar } from "./artisan-card";
import { BookingRow } from "./booking-row";
import { AreaSelect } from "./location-picker";
import { Button, Card, ErrorNote, Field, inputCls, LinkButton } from "./ui";

function dateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

export function JobsClient({ initialJobs }: { initialJobs: OpenJob[] }) {
  const { state, viewer, me, config } = useStore();
  const router = useRouter();

  const [jobs, setJobs] = useState<OpenJob[]>(initialJobs);
  const [prevInitial, setPrevInitial] = useState(initialJobs);
  if (initialJobs !== prevInitial) {
    setPrevInitial(initialJobs);
    setJobs(initialJobs);
  }

  const [tab, setTab] = useState<"board" | "bookings">("board");
  const [bookingTab, setBookingTab] = useState<"open" | "closed">("open");

  // Board filters
  const [tradeFilter, setTradeFilter] = useState<Trade | "">(me?.trade ?? "");
  const [stateFilter, setStateFilter] = useState("");
  const [query, setQuery] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);

  // Customer post job form
  const [composerOpen, setComposerOpen] = useState(false);
  const [postTrade, setPostTrade] = useState<Trade>("plumbing");
  const [postArea, setPostArea] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postDesc, setPostDesc] = useState("");
  const [postBudget, setPostBudget] = useState("");
  const [postDate, setPostDate] = useState("");
  const [postBusy, setPostBusy] = useState(false);
  const [postErr, setPostErr] = useState<string | null>(null);

  // Artisan quote drawer state
  const [quotingId, setQuotingId] = useState<string | null>(null);
  const [quoteNaira, setQuoteNaira] = useState("");
  const [quoteDate, setQuoteDate] = useState("");
  const [quoteDesc, setQuoteDesc] = useState("");
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);

  // Accept / close action state
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const myBookings = useMemo(() => {
    if (!viewer) return [];
    return state.bookings.filter((b) => (me ? b.artisanId === me.id : b.customerId === viewer.id));
  }, [state.bookings, viewer, me]);

  const openBookings = useMemo(() => myBookings.filter((b) => isOpen(b.status)), [myBookings]);
  const closedBookings = useMemo(() => myBookings.filter((b) => !isOpen(b.status)), [myBookings]);

  const filteredJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (onlyMine && viewer && j.customerId !== viewer.id) return false;
      if (!onlyMine && j.status !== "open" && (!viewer || j.customerId !== viewer.id)) return false;
      if (tradeFilter && j.trade !== tradeFilter) return false;
      if (stateFilter) {
        const a = areaById(j.areaId);
        if (!a || a.stateId !== stateFilter) return false;
      }
      if (q) {
        const hay = `${j.title} ${j.description} ${tradeById(j.trade).label} ${areaLabel(j.areaId)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, onlyMine, viewer, tradeFilter, stateFilter, query]);

  const artisanNameOf = (id: string) => state.artisans.find((a) => a.id === id)?.businessName ?? "Artisan";

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    if (!postArea || postArea.startsWith("state:")) {
      setPostErr("Choose a specific local government area or use your location.");
      return;
    }
    const tCheck = containsContactInfo(postTitle);
    if (tCheck.blocked) {
      setPostErr(tCheck.reason);
      return;
    }
    const dCheck = containsContactInfo(postDesc);
    if (dCheck.blocked) {
      setPostErr(dCheck.reason);
      return;
    }

    setPostErr(null);
    setPostBusy(true);
    const res = await createOpenJob({
      title: postTitle,
      description: postDesc,
      trade: postTrade,
      areaId: postArea,
      budgetNaira: postBudget ? Number(postBudget) : null,
      preferredDate: postDate || "Flexible",
    });
    setPostBusy(false);
    if (res.error) {
      setPostErr(res.error);
      return;
    }
    setPostTitle("");
    setPostDesc("");
    setPostBudget("");
    setPostDate("");
    setComposerOpen(false);
    router.refresh();
  }

  async function handleSendQuote(jobId: string) {
    const amount = Number(quoteNaira);
    if (!(amount > 0)) {
      setQuoteErr("Enter a quote amount in Naira.");
      return;
    }
    const check = containsContactInfo(quoteDesc);
    if (check.blocked) {
      setQuoteErr(check.reason);
      return;
    }
    setQuoteErr(null);
    setQuoteBusy(true);
    const res = await submitJobQuote({
      jobId,
      naira: amount,
      description: quoteDesc,
      proposedDate: quoteDate || "To be agreed",
    });
    setQuoteBusy(false);
    if (res.error) {
      setQuoteErr(res.error);
      return;
    }
    setQuotingId(null);
    setQuoteNaira("");
    setQuoteDesc("");
    setQuoteDate("");
    router.refresh();
  }

  async function handleAcceptQuote(quoteId: string) {
    setActionErr(null);
    setActionBusy(quoteId);
    const res = await acceptJobQuote(quoteId);
    setActionBusy(null);
    if (res.error) {
      setActionErr(res.error);
      return;
    }
    if (res.bookingId) {
      router.push(`/requests/${res.bookingId}`);
    } else {
      router.refresh();
    }
  }

  async function handleCloseJob(jobId: string) {
    setActionErr(null);
    setActionBusy(jobId);
    const res = await closeOpenJob(jobId);
    setActionBusy(null);
    if (res.error) {
      setActionErr(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold sm:text-4xl">Jobs</h1>
          <p className="mt-1 text-slate">
            {me
              ? "Quote on open customer jobs or manage your direct booking requests."
              : "Post an open job to receive written quotes, or manage your active bookings."}
          </p>
        </div>

        {viewer && !me && tab === "board" && (
          <Button variant="gold" onClick={() => setComposerOpen(!composerOpen)}>
            <Plus className="h-4 w-4" aria-hidden />
            {composerOpen ? "Hide form" : "Post an open job"}
          </Button>
        )}
        {viewer && me && (
          <LinkButton href="/account" variant="ghost">
            Account overview
          </LinkButton>
        )}
        {!viewer && (
          <LinkButton href="/auth/sign-in?next=%2Fjobs" variant="gold">
            Sign in to post or quote
          </LinkButton>
        )}
      </div>

      {/* Top Tabs: Open Job Board vs My Bookings */}
      <div className="flex gap-1.5 rounded-full border border-line bg-white/5 p-1" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "board"}
          onClick={() => setTab("board")}
          className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-xs font-extrabold uppercase tracking-wide transition sm:px-4 ${tab === "board" ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
        >
          <span>Open jobs</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${tab === "board" ? "bg-midnight/10 text-midnight" : "bg-white/10 text-slate"}`}>
            {jobs.filter((j) => j.status === "open").length}
          </span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "bookings"}
          onClick={() => setTab("bookings")}
          className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-xs font-extrabold uppercase tracking-wide transition sm:px-4 ${tab === "bookings" ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
        >
          <span>{me ? "Active jobs" : "Direct bookings"}</span>
          {viewer && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${openBookings.length > 0 ? "bg-gold text-midnight" : tab === "bookings" ? "bg-midnight/10 text-midnight" : "bg-white/10 text-slate"}`}>
              {myBookings.length}
            </span>
          )}
        </button>
      </div>

      {tab === "board" ? (
        <div className="space-y-5">
          {/* Customer Job Posting Form */}
          {composerOpen && viewer && !me && (
            <Card className="border-gold/40 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-extrabold">Post an open job</h2>
                  <p className="text-sm text-slate">Verified artisans near you send written quotes. You pay only when you accept a quote.</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-verified">
                  <ShieldCheck className="h-4 w-4" aria-hidden /> Escrow protected
                </span>
              </div>

              <form onSubmit={handleCreateJob} className="mt-5 grid gap-4 sm:grid-cols-2">
                <Field label="Trade needed">
                  <select value={postTrade} onChange={(e) => setPostTrade(e.target.value as Trade)} className={inputCls}>
                    {TRADES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Target budget (₦, optional)">
                  <input
                    inputMode="numeric"
                    value={postBudget}
                    onChange={(e) => setPostBudget(e.target.value.replace(/[^\d]/g, ""))}
                    placeholder="e.g. 25000"
                    className={inputCls}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Where is the job?">
                    <AreaSelect value={postArea} onChange={setPostArea} allLabel="Choose a state" />
                  </Field>
                </div>
                <Field label="Job title">
                  <input
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="e.g. Install 1.5HP split AC in bedroom"
                    maxLength={120}
                    required
                    className={inputCls}
                  />
                </Field>
                <Field label="When do you need it?">
                  <input
                    value={postDate}
                    onChange={(e) => setPostDate(e.target.value)}
                    placeholder="e.g. This Saturday morning"
                    maxLength={40}
                    className={inputCls}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Describe the job" hint="Do not include phone numbers or external handles — chat opens right inside Sabihand.">
                    <textarea
                      value={postDesc}
                      onChange={(e) => setPostDesc(e.target.value)}
                      rows={3}
                      maxLength={2000}
                      required
                      placeholder="Explain what needs fixing or building, materials available, and access details."
                      className={inputCls}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2 space-y-3">
                  <ErrorNote message={postErr} />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="gold" disabled={postBusy}>
                      {postBusy ? "Publishing..." : "Publish job"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setComposerOpen(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              </form>
            </Card>
          )}

          {/* Filters */}
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search jobs by title, area or trade"
                aria-label="Search open jobs"
                className="min-h-10 w-full rounded-full border border-line bg-solid pl-10 pr-4 text-sm text-ink placeholder:text-muted focus:border-trust focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by trade"
              value={tradeFilter}
              onChange={(e) => setTradeFilter(e.target.value as Trade | "")}
              className="min-h-10 rounded-full border border-line bg-solid px-3.5 text-xs font-bold text-ink"
            >
              <option value="">All trades</option>
              {TRADES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>

            <select
              aria-label="Filter by state"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="min-h-10 rounded-full border border-line bg-solid px-3.5 text-xs font-bold text-ink"
            >
              <option value="">All states</option>
              {STATES.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>

            {viewer && !me && (
              <button
                type="button"
                onClick={() => setOnlyMine(!onlyMine)}
                className={`min-h-10 rounded-full border px-3.5 text-xs font-bold transition ${onlyMine ? "border-gold bg-gold text-midnight" : "border-line text-slate hover:text-ink"}`}
              >
                My posted jobs
              </button>
            )}
          </Card>

          <ErrorNote message={actionErr} />

          {/* Open Job Cards */}
          {!config.dataAvailable ? (
            <Card className="p-8 text-center">
              <p className="font-bold">Open jobs are temporarily unavailable</p>
              <p className="mt-1 text-sm text-slate">We could not load open jobs right now. Please refresh in a moment.</p>
            </Card>
          ) : filteredJobs.length === 0 ? (
            <Card className="p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-gold">
                <Briefcase className="h-6 w-6" aria-hidden />
              </div>
              <h2 className="mt-3 text-xl font-extrabold">No open jobs match your filter</h2>
              <p className="mt-1 text-sm text-slate">
                {me
                  ? "Try clearing your trade or state filter to see more customer requests."
                  : "Post an open job to invite quotes from verified artisans near you."}
              </p>
              {viewer && !me && (
                <div className="mt-5">
                  <Button variant="gold" onClick={() => setComposerOpen(true)}>Post an open job</Button>
                </div>
              )}
            </Card>
          ) : (
            <div className="space-y-4">
              {filteredJobs.map((job) => {
                const isOwner = Boolean(viewer && job.customerId === viewer.id);
                const myQuote = me ? job.quotes.find((q) => q.artisanId === me.id) : undefined;
                const isQuoting = quotingId === job.id;

                return (
                  <Card key={job.id} className="p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase tracking-wider text-gold">
                          {tradeById(job.trade).label} · {job.status === "open" ? "Open for quotes" : job.status === "assigned" ? "Assigned" : "Closed"}
                        </p>
                        <h2 className="mt-1 text-xl font-extrabold text-ink">{job.title}</h2>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" aria-hidden />
                            {areaLabel(job.areaId)}
                          </span>
                          <span>·</span>
                          <span>Posted {dateLabel(job.createdAt)}</span>
                          <span>·</span>
                          <span>Preferred: {job.preferredDate}</span>
                          <span>·</span>
                          <span>By {isOwner ? "You" : job.customerName.split(/\s+/)[0]}</span>
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Budget</p>
                        <p className="font-display text-lg font-extrabold text-ink tabular-nums">
                          {job.budgetKobo ? formatNaira(job.budgetKobo) : "Open to quotes"}
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate">
                      {job.description}
                    </p>

                    {/* Owner Actions & Received Quotes */}
                    {isOwner && (
                      <div className="mt-5 space-y-3 border-t border-line pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-extrabold text-ink">
                            Quotes received ({job.quotes.length})
                          </p>
                          <div className="flex items-center gap-2">
                            {job.assignedBookingId && (
                              <LinkButton href={`/requests/${job.assignedBookingId}`} variant="gold" className="!min-h-9 !px-4 !text-xs">
                                Open booking &amp; pay
                              </LinkButton>
                            )}
                            {job.status === "open" && (
                              <Button
                                type="button"
                                variant="ghost"
                                disabled={actionBusy === job.id}
                                onClick={() => void handleCloseJob(job.id)}
                                className="!min-h-9 !px-4 !text-xs"
                              >
                                Close job
                              </Button>
                            )}
                          </div>
                        </div>

                        {job.quotes.length === 0 ? (
                          <p className="text-sm text-muted">No artisan quotes yet. Verified artisans in this trade and area will see your post.</p>
                        ) : (
                          <div className="grid gap-3">
                            {job.quotes.map((q) => (
                              <div key={q.id} className="rounded-2xl border border-line bg-white/[0.03] p-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="flex items-center gap-3">
                                    <Avatar name={q.artisanName} size={40} trade={job.trade} photoId={q.artisanPhotoId} verified={q.artisanVerified} />
                                    <div>
                                      <div className="flex items-center gap-1.5">
                                        <Link href={`/artisans/${q.artisanId}`} className="font-extrabold text-ink hover:text-gold">
                                          {q.businessName}
                                        </Link>
                                        {q.artisanVerified && <BadgeCheck className="h-4 w-4 text-verified" aria-hidden />}
                                      </div>
                                      <p className="text-xs text-muted">Proposed date: {q.proposedDate}</p>
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <p className="font-display text-lg font-extrabold text-gold tabular-nums">{formatNaira(q.amountKobo)}</p>
                                    <p className="text-[11px] font-bold uppercase text-muted">{q.status}</p>
                                  </div>
                                </div>
                                <p className="mt-2.5 text-sm text-slate">{q.description}</p>
                                {job.status === "open" && q.status === "pending" && (
                                  <div className="mt-3 flex flex-wrap gap-2">
                                    <Button
                                      type="button"
                                      variant="gold"
                                      disabled={actionBusy === q.id}
                                      onClick={() => void handleAcceptQuote(q.id)}
                                      className="!min-h-9 !px-4 !text-xs"
                                    >
                                      {actionBusy === q.id ? "Creating booking..." : "Accept quote & pay"}
                                    </Button>
                                    <Link
                                      href={`/artisans/${q.artisanId}`}
                                      className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line px-3.5 text-xs font-bold text-slate hover:text-ink"
                                    >
                                      View profile <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                                    </Link>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Artisan Quote Section */}
                    {me && !isOwner && job.status === "open" && (
                      <div className="mt-5 space-y-3 border-t border-line pt-4">
                        {myQuote && !isQuoting && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-verified/30 bg-verified-soft/30 px-4 py-3 text-sm">
                            <span className="flex items-center gap-2 font-semibold text-ink">
                              <CheckCircle2 className="h-4 w-4 text-verified" aria-hidden />
                              You quoted <strong className="tabular-nums">{formatNaira(myQuote.amountKobo)}</strong> ({myQuote.proposedDate})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setQuotingId(job.id);
                                setQuoteNaira(String(Math.round(myQuote.amountKobo / 100)));
                                setQuoteDate(myQuote.proposedDate);
                                setQuoteDesc(myQuote.description);
                              }}
                              className="text-xs font-extrabold text-gold hover:underline"
                            >
                              Update quote
                            </button>
                          </div>
                        )}

                        {!myQuote && !isQuoting && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-muted">
                              {job.budgetKobo
                                ? `Customer target: ${formatNaira(nairaToKobo(job.budgetKobo / 100))}`
                                : "Send a clear written quote to start chat and get booked."}
                            </span>
                            <Button
                              type="button"
                              variant="gold"
                              onClick={() => {
                                setQuotingId(job.id);
                                setQuoteNaira(job.budgetKobo ? String(Math.round(job.budgetKobo / 100)) : "");
                                setQuoteDate(job.preferredDate);
                                setQuoteDesc("");
                                setQuoteErr(null);
                              }}
                              className="!min-h-9 !px-4 !text-xs"
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden />
                              Submit quote
                            </Button>
                          </div>
                        )}

                        {isQuoting && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleSendQuote(job.id);
                            }}
                            className="grid gap-3 rounded-2xl border border-gold/40 bg-white/[0.03] p-4 sm:grid-cols-2"
                          >
                            <Field label="Your price (₦)">
                              <input
                                inputMode="numeric"
                                value={quoteNaira}
                                onChange={(e) => setQuoteNaira(e.target.value.replace(/[^\d]/g, ""))}
                                required
                                placeholder="e.g. 22000"
                                className={inputCls}
                              />
                            </Field>
                            <Field label="Proposed date">
                              <input
                                value={quoteDate}
                                onChange={(e) => setQuoteDate(e.target.value)}
                                maxLength={40}
                                placeholder="e.g. Tomorrow morning"
                                className={inputCls}
                              />
                            </Field>
                            <div className="sm:col-span-2">
                              <Field label="What your quote covers" hint="No phone numbers or outside handles — customer confirms and pays inside Sabihand.">
                                <textarea
                                  value={quoteDesc}
                                  onChange={(e) => setQuoteDesc(e.target.value)}
                                  rows={2}
                                  maxLength={1000}
                                  required
                                  placeholder="Scope of work, workmanship warranty, and whether materials are included."
                                  className={inputCls}
                                />
                              </Field>
                            </div>
                            <div className="sm:col-span-2 space-y-2">
                              <ErrorNote message={quoteErr} />
                              <div className="flex gap-2">
                                <Button type="submit" variant="gold" disabled={quoteBusy} className="!min-h-9 !px-4 !text-xs">
                                  {quoteBusy ? "Sending..." : "Send quote"}
                                </Button>
                                <Button type="button" variant="ghost" onClick={() => setQuotingId(null)} className="!min-h-9 !px-4 !text-xs">
                                  Cancel
                                </Button>
                              </div>
                            </div>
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
      ) : (
        /* My Bookings Tab */
        <div className="space-y-4">
          {!viewer ? (
            <Card className="mx-auto max-w-lg p-8 text-center">
              <h2 className="text-2xl font-extrabold">Sign in to view your bookings</h2>
              <p className="mt-2 text-slate">Track direct requests, open-job bookings, quotes, and escrow status.</p>
              <div className="mt-5 flex justify-center gap-3">
                <LinkButton href="/auth/sign-in?next=%2Fjobs" variant="gold">Sign in</LinkButton>
                <LinkButton href="/auth/sign-up?next=%2Fjobs" variant="ghost">Get started</LinkButton>
              </div>
            </Card>
          ) : myBookings.length === 0 ? (
            <Card className="p-8 text-center">
              <h2 className="text-xl font-extrabold">No bookings yet</h2>
              <p className="mt-2 text-sm text-slate">
                {me
                  ? "Browse the Open Job Board to send quotes, or share your public profile link with clients."
                  : "Post an open job or pick a verified artisan directly from the directory."}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <Button variant="gold" onClick={() => setTab("board")}>
                  Browse Open Job Board
                </Button>
                {!me && (
                  <LinkButton href="/artisans" variant="ghost">
                    Find an artisan
                  </LinkButton>
                )}
              </div>
            </Card>
          ) : (
            <>
              <div className="flex gap-1.5 rounded-full border border-line bg-white/5 p-1" role="tablist">
                <button
                  role="tab"
                  aria-selected={bookingTab === "open"}
                  onClick={() => setBookingTab("open")}
                  className={`flex-1 rounded-full py-2 text-xs font-extrabold uppercase tracking-wide transition ${bookingTab === "open" ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
                >
                  In progress ({openBookings.length})
                </button>
                <button
                  role="tab"
                  aria-selected={bookingTab === "closed"}
                  onClick={() => setBookingTab("closed")}
                  className={`flex-1 rounded-full py-2 text-xs font-extrabold uppercase tracking-wide transition ${bookingTab === "closed" ? "bg-white text-midnight" : "text-slate hover:text-ink"}`}
                >
                  Finished ({closedBookings.length})
                </button>
              </div>

              <div className="space-y-3">
                {(bookingTab === "open" ? openBookings : closedBookings).length === 0 ? (
                  <Card className="p-6 text-center text-slate">
                    {bookingTab === "open" ? "No active bookings right now." : "Finished bookings appear here."}
                  </Card>
                ) : (
                  (bookingTab === "open" ? openBookings : closedBookings).map((b) => (
                    <BookingRow
                      key={b.id}
                      b={b}
                      artisanName={artisanNameOf(b.artisanId)}
                      showCustomer={Boolean(me)}
                    />
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

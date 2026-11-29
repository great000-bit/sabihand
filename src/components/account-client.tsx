"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Camera,
  Check,
  Clock,
  Compass,
  CreditCard,
  Eye,
  Inbox,
  LayoutGrid,
  Lock,
  LogOut,
  MessageSquare,
  Newspaper,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Wallet,
  Zap,
} from "lucide-react";
import { PayoutAccount } from "./payout-account";
import { authClient } from "@/lib/auth/client";
import { isOpen } from "@/lib/booking";
import { areaLabel, areasInState, MAX_AREAS, stateById, STATES, tradeById } from "@/lib/catalog";
import { containsContactInfo } from "@/lib/contact-guard";
import { greetingAt, ROTATE_MS } from "@/lib/greetings";
import { artisanPayoutKobo, formatNaira, formatNairaShort } from "@/lib/money";
import { ratingSummary } from "@/lib/reviews";
import { useStore } from "@/lib/store";
import type { Artisan, Booking } from "@/lib/types";
import * as actions from "@/server/actions";
import { adminSignOut } from "@/server/admin-auth/actions";
import { Avatar } from "./artisan-card";
import { BookingRow } from "./booking-row";
import { SignedInOnly } from "./gate";
import { LocateButton } from "./location-picker";
import { ProfilePhotos } from "./photo-tools";
import { Button, Card, ErrorNote, Field, inputCls, LinkButton, StatCard } from "./ui";

const glass =
  "rounded-[22px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.065),rgba(255,255,255,0.015))] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_60px_-30px_rgba(0,0,0,0.9)] backdrop-blur-xl";

type ArtisanTab = "overview" | "profile" | "photos" | "payout" | "verify" | "reviews";

function Greeting({ name }: { name: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      t = setTimeout(tick, ROTATE_MS - (Date.now() % ROTATE_MS) + 20);
    };
    tick();
    return () => clearTimeout(t);
  }, []);
  const g = now === null ? { language: "English", text: "Welcome back" } : greetingAt(now, new Date(now).getHours());
  return (
    <h1 className="text-[28px] font-extrabold leading-tight sm:text-4xl" aria-live="off">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={g.text}
          initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
          transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
          className="inline-block"
          lang={{ Yorùbá: "yo", Igbo: "ig", Hausa: "ha", Pidgin: "pcm", Ikwerre: "ikw" }[g.language] ?? "en"}
          title={g.language}
        >
          <span className="bg-[linear-gradient(100deg,#F6D27A,#E3A92B_55%,#C78B1C)] bg-clip-text text-transparent">{g.text}</span>
          <span className="text-ink">, {name}</span>
        </motion.span>
      </AnimatePresence>
    </h1>
  );
}

function EarningsChart({
  jobs,
  payments,
}: {
  jobs: Booking[];
  payments: { bookingId: string; amountKobo: number; status: string; createdAt: string }[];
}) {
  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
      const total = payments
        .filter((p) => p.status !== "refunded" && jobs.some((b) => b.id === p.bookingId))
        .filter((p) => {
          const c = new Date(p.createdAt);
          return c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth();
        })
        .reduce((s, p) => s + artisanPayoutKobo(p.amountKobo), 0);
      return { label: d.toLocaleDateString("en-NG", { month: "short" }), total };
    });
  }, [jobs, payments]);

  const max = Math.max(...months.map((m) => m.total), 1);
  const sum = months.reduce((s, m) => s + m.total, 0);
  const [pick, setPick] = useState(5);
  const shown = months[pick];

  return (
    <div className={`${glass} flex flex-col p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Money in, last 6 months</p>
          <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">{formatNaira(sum)}</p>
        </div>
        <span className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-midnight">After commission</span>
      </div>
      <div className="relative mt-6 grid h-48 grid-cols-6 items-end gap-2.5 sm:gap-4" role="list" aria-label="Earnings by month">
        {months.map((m, i) => {
          const h = sum ? Math.max(6, Math.round((m.total / max) * 100)) : [34, 48, 28, 60, 42, 68][i];
          const on = i === pick;
          return (
            <button
              key={m.label}
              role="listitem"
              onClick={() => setPick(i)}
              onMouseEnter={() => setPick(i)}
              aria-label={`${m.label}: ${formatNaira(m.total)}`}
              className="group relative flex h-full flex-col justify-end"
            >
              <span
                style={{ height: `${h}%` }}
                className={`relative block w-full rounded-t-xl rounded-b-md transition-all duration-500 ${on ? "bg-[linear-gradient(180deg,#F4C95A,#E3A92B_55%,rgba(227,169,43,0.15))] shadow-[0_0_40px_-8px_rgba(227,169,43,0.7)]" : sum ? "bg-[linear-gradient(180deg,rgba(255,255,255,0.16),rgba(255,255,255,0.03))] group-hover:bg-white/15" : "bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.01))]"}`}
              >
                {on && (
                  <span className="absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#141518] px-2.5 py-1.5 text-[11px] font-semibold tabular-nums shadow-xl">
                    {formatNairaShort(m.total)}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 grid grid-cols-6 gap-2.5 text-center text-xs text-muted sm:gap-4">
        {months.map((m, i) => (
          <span key={m.label} className={i === pick ? "font-semibold text-ink" : ""}>{m.label}</span>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        {sum
          ? `${shown.label}: ${formatNaira(shown.total)} paid in by customers (your share, held or released).`
          : "Your earnings appear here as customers pay for jobs."}
      </p>
    </div>
  );
}

function ProfileSettings({ me }: { me: Artisan }) {
  const { act, busy } = useStore();
  const [businessName, setBusinessName] = useState(me.businessName);
  const [bio, setBio] = useState(me.bio);
  const [availability, setAvailability] = useState(me.availability);
  const [areas, setAreas] = useState<string[]>(me.areaIds);
  const [stateId, setStateId] = useState("");
  const [find, setFind] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    for (const [label, val] of [
      ["Business name", businessName],
      ["Bio", bio],
      ["Availability", availability],
    ] as const) {
      const check = containsContactInfo(val);
      if (check.blocked) {
        setErr(`${label}: ${check.reason}`);
        return;
      }
    }
    if (areas.length === 0) {
      setErr("Choose at least one area you serve.");
      return;
    }
    const res = await act(() =>
      actions.updateArtisanProfile(me.id, {
        businessName,
        bio,
        availability,
        areaIds: areas,
      }),
    );
    setErr(res);
    if (!res) setSaved(true);
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">Profile &amp; areas served</h2>
          <p className="text-sm text-slate">Update your business details. Phone numbers and outside links stay blocked from public profiles.</p>
        </div>
        <Link href={`/artisans/${me.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gold hover:underline">
          View public profile <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>

      <form onSubmit={save} className="mt-5 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name">
            <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={80} required className={inputCls} />
          </Field>
          <Field label="Availability">
            <input value={availability} onChange={(e) => setAvailability(e.target.value)} maxLength={120} placeholder="Mon to Sat, 8am to 6pm" className={inputCls} />
          </Field>
        </div>

        <Field label="About your work" hint="Describe your craft, years of experience, and standards. No phone numbers or social handles.">
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={4} maxLength={600} className={inputCls} />
        </Field>

        <div className="rounded-2xl border border-line bg-white/[0.02] p-4">
          <p className="text-xs font-extrabold uppercase tracking-wider text-muted">Private phone on file</p>
          <p className="mt-1 font-semibold text-ink">{me.phone || "Not set"}</p>
          <p className="mt-0.5 text-xs text-muted">Only the Sabihand verification team can see this number. It is never shared with customers.</p>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-bold text-ink">Areas you serve ({areas.length})</legend>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-start">
            <select aria-label="State" value={stateId} onChange={(e) => { setStateId(e.target.value); setFind(""); }} className={inputCls}>
              <option value="">Add areas from a state</option>
              {STATES.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <LocateButton
              onFound={(a) => {
                setStateId(a.stateId);
                setAreas((cur) => (cur.includes(a.id) || cur.length >= MAX_AREAS ? cur : [...cur, a.id]));
              }}
            />
          </div>

          {stateId && (() => {
            const inState = areasInState(stateId);
            const shown = inState.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase()));
            return (
              <div className="space-y-2">
                {inState.length > 10 && (
                  <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Search ${stateById(stateId)?.name} areas`} className={inputCls} />
                )}
                <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                  {shown.map((a) => (
                    <label key={a.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold has-[:checked]:border-trust has-[:checked]:bg-tint-blue">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-trust"
                        checked={areas.includes(a.id)}
                        onChange={(e) =>
                          setAreas(
                            e.target.checked
                              ? areas.length >= MAX_AREAS
                                ? areas
                                : [...areas, a.id]
                              : areas.filter((x) => x !== a.id),
                          )
                        }
                      />
                      {a.name}
                    </label>
                  ))}
                </div>
              </div>
            );
          })()}

          {areas.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {areas.slice(0, 14).map((id) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => setAreas(areas.filter((x) => x !== id))}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-tint-blue px-3 text-xs font-bold text-link"
                >
                  {areaLabel(id)} <span aria-hidden>×</span>
                </button>
              ))}
              {areas.length > 14 && <span className="self-center text-xs font-semibold text-muted">+{areas.length - 14} more</span>}
            </div>
          )}
        </fieldset>

        <ErrorNote message={err} />
        {saved && <p className="text-sm font-bold text-verified">Profile changes saved.</p>}
        <Button type="submit" variant="gold" disabled={busy}>
          {busy ? "Saving..." : "Save changes"}
        </Button>
      </form>
    </Card>
  );
}

function VerificationSection({ me }: { me: Artisan }) {
  const { act, busy } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const v = me.verification;
  const steps = [
    ["Phone number", "We call or text the private number on your account."],
    ["Valid ID", "NIN slip, voter's card, driver's licence or passport."],
    ["Address", "Where you work or live."],
    ["Bank account", "Your payout account name must match your name."],
  ];
  return (
    <div className={`${glass} p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <p className={`text-xs font-bold uppercase tracking-[0.2em] ${v.status === "verified" ? "text-verified" : "text-gold"}`}>
            {v.status === "verified" ? "Verified" : v.status === "pending" ? "Under review" : v.status === "rejected" ? "Not approved" : "Not verified"}
          </p>
          <h2 className="mt-2 text-2xl font-extrabold">
            {v.status === "verified" ? "You are verified" : v.status === "pending" ? "The team is checking your details" : "Get the verified badge"}
          </h2>
          <p className="mt-1 text-slate">
            {v.status === "verified"
              ? "Customers see your badge and you are shown first in search."
              : v.status === "rejected"
                ? v.note ?? "Update your details and apply again."
                : "Verified artisans are shown first in search and get more requests."}
          </p>
        </div>
        {v.status !== "pending" && v.status !== "verified" && (
          <Button variant="gold" disabled={busy} onClick={async () => setErr(await act(() => actions.submitVerification(me.id)))}>
            Submit for verification
          </Button>
        )}
      </div>
      <ol className="mt-6 grid gap-3 sm:grid-cols-2">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-white/[0.07] text-sm font-bold text-gold">
              {v.status === "verified" ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
            </span>
            <span>
              <span className="block font-semibold">{t}</span>
              <span className="block text-sm text-muted">{d}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-3"><ErrorNote message={err} /></div>
    </div>
  );
}

function ReviewsSection({ me }: { me: Artisan }) {
  const { state, act, busy } = useStore();
  const [reporting, setReporting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const reviews = state.reviews.filter((r) => r.artisanId === me.id);
  if (reviews.length === 0) {
    return (
      <div className={`${glass} flex flex-col items-center gap-2 px-5 py-14 text-center`}>
        <Star className="h-8 w-8 text-gold" aria-hidden />
        <p className="font-semibold">No reviews yet</p>
        <p className="max-w-sm text-sm text-muted">Reviews appear after a customer confirms a finished job.</p>
      </div>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="md:col-span-2"><ErrorNote message={err} /></div>
      {reviews.map((r) => (
        <div key={r.id} className={`${glass} p-5`}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{r.customerName}</p>
            <p className="text-gold" aria-label={`${r.rating} out of 5`}>
              {"★".repeat(r.rating)}<span className="text-white/15">{"★".repeat(5 - r.rating)}</span>
            </p>
          </div>
          {r.text && <p className="mt-2 text-slate">{r.text}</p>}
          {reporting === r.id ? (
            <div className="mt-3 space-y-2">
              <Field label="Why is this review unfair or false?">
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={inputCls} />
              </Field>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    const e = await act(() => actions.reportReview(r.id, reason));
                    setErr(e);
                    if (!e) {
                      setReporting(null);
                      setReason("");
                    }
                  }}
                >
                  Send report
                </Button>
                <Button variant="ghost" onClick={() => setReporting(null)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <button className="mt-3 text-xs font-bold text-muted hover:text-gold" onClick={() => setReporting(r.id)}>
              Report this review
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function SignOutButton() {
  const { viewer } = useStore();
  if (!viewer) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await Promise.allSettled([authClient.signOut(), viewer.isAdmin ? adminSignOut() : Promise.resolve()]);
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/";
      }}
      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-alert/40 px-4 text-sm font-bold text-alert transition hover:bg-alert-soft"
    >
      <LogOut className="h-4 w-4" aria-hidden />
      Sign out
    </button>
  );
}

function ArtisanAccount({ me }: { me: Artisan }) {
  const { state } = useStore();
  const [tab, setTab] = useState<ArtisanTab>("overview");
  const [copied, setCopied] = useState(false);

  const jobs = state.bookings.filter((b) => b.artisanId === me.id);
  const incoming = jobs.filter((b) => b.status === "pending_response");
  const active = jobs.filter((b) => isOpen(b.status) && b.status !== "pending_response");
  const toConfirm = jobs.filter((b) => b.status === "in_progress" && b.artisanMarkedDoneAt);
  const done = jobs.filter((b) => b.status === "completed");
  const mine = state.payments.filter((p) => jobs.some((b) => b.id === p.bookingId));
  const released = mine.filter((p) => p.status === "released").reduce((s, p) => s + artisanPayoutKobo(p.amountKobo), 0);
  const paidOut = mine.filter((p) => p.payout).reduce((s, p) => s + artisanPayoutKobo(p.amountKobo), 0);
  const held = mine.filter((p) => p.status === "held").reduce((s, p) => s + artisanPayoutKobo(p.amountKobo), 0);
  const reviews = state.reviews.filter((r) => r.artisanId === me.id);
  const { count, average } = ratingSummary(reviews);
  const first = me.name.trim().split(/\s+/)[0] || me.businessName;

  const share = async () => {
    const url = `${window.location.origin}/artisans/${me.id}`;
    try {
      if (navigator.share) await navigator.share({ title: me.businessName, text: `Book ${me.businessName} on Sabihand`, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {}
  };

  const nav: { id: ArtisanTab; label: string; icon: React.ReactNode; dot?: boolean }[] = [
    { id: "overview", label: "Overview", icon: <LayoutGrid className="h-4 w-4" /> },
    { id: "profile", label: "Profile & settings", icon: <Settings className="h-4 w-4" /> },
    { id: "photos", label: "Photos", icon: <Camera className="h-4 w-4" />, dot: !me.photoId },
    { id: "payout", label: "Payout bank", icon: <CreditCard className="h-4 w-4" />, dot: !me.bank },
    { id: "verify", label: "Verification", icon: <ShieldCheck className="h-4 w-4" />, dot: me.verification.status !== "verified" && me.verification.status !== "pending" },
    { id: "reviews", label: "Reviews", icon: <Star className="h-4 w-4" /> },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <div className={`${glass} sticky top-24 flex flex-col gap-5 p-4`}>
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2.5">
            <Avatar name={me.name} size={42} trade={me.trade} photoId={me.photoId} verified={me.verification.status === "verified"} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{me.businessName}</p>
              <p className="truncate text-xs text-muted">{tradeById(me.trade).label}</p>
            </div>
          </div>

          <nav aria-label="Account sections" className="grid gap-1">
            {nav.map((n) => (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition ${tab === n.id ? "border border-white/10 bg-white/[0.08] text-ink" : "border border-transparent text-slate hover:bg-white/[0.04] hover:text-ink"}`}
              >
                <span className={tab === n.id ? "text-gold" : ""}>{n.icon}</span>
                <span className="flex-1">{n.label}</span>
                {n.dot && <span className="h-2 w-2 rounded-full bg-gold" aria-label="Needs attention" />}
              </button>
            ))}
          </nav>

          <div className="border-t border-white/10 pt-4 flex flex-col gap-2">
            <LinkButton href={`/artisans/${me.id}`} variant="ghost" className="w-full !min-h-10 !text-xs">
              <Eye className="h-4 w-4" aria-hidden /> Public profile
            </LinkButton>
            <SignOutButton />
          </div>
        </div>
      </aside>

      <div className="min-w-0 space-y-5">
        <nav aria-label="Account sections" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:hidden">
          {nav.map((n) => (
            <button
              key={n.id}
              onClick={() => setTab(n.id)}
              className={`flex flex-none items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-bold ${tab === n.id ? "border-gold/50 bg-gold text-midnight" : "border-white/10 bg-white/[0.04] text-slate"}`}
            >
              {n.icon}
              {n.label}
            </button>
          ))}
        </nav>

        {tab === "overview" && (
          <>
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <Greeting name={first} />
                <p className="mt-1 text-slate">Account overview for {me.businessName}.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={share}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 text-sm font-semibold hover:bg-white/[0.08]"
                >
                  <Share2 className="h-4 w-4" aria-hidden />
                  {copied ? "Copied" : "Share profile"}
                </button>
                <LinkButton href={`/artisans/${me.id}`} variant="gold" className="!min-h-10 !px-4 !text-sm">
                  <Eye className="h-4 w-4" aria-hidden /> Public profile
                </LinkButton>
              </div>
            </header>

            <div className="grid gap-4 md:grid-cols-3">
              <StatCard
                tone="gold"
                label="Earned"
                value={formatNaira(released)}
                hint={paidOut > 0 ? `${formatNairaShort(paidOut)} paid out` : "After Sabihand commission"}
              />
              <StatCard label="Held for you" value={formatNaira(held)} hint="Released when customer confirms" />
              <StatCard
                label="Rating"
                value={average === null ? "New" : `${average.toFixed(1)} ★`}
                hint={count ? `${count} ${count === 1 ? "review" : "reviews"}` : "No reviews yet"}
              />
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
              <div className={`${glass} p-5`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">Jobs summary</h2>
                    <p className="text-xs text-muted">Open requests &amp; ongoing work</p>
                  </div>
                  <Link href="/jobs" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gold px-3.5 text-xs font-bold text-midnight hover:brightness-110">
                    Open jobs <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase text-gold"><Inbox className="h-4 w-4" /> New</p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">{incoming.length}</p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase text-sky-300"><Zap className="h-4 w-4" /> Active</p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">{active.length}</p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase text-violet-300"><Clock className="h-4 w-4" /> Confirm</p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">{toConfirm.length}</p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase text-verified"><Check className="h-4 w-4" /> Done</p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">{done.length}</p>
                  </div>
                </div>
              </div>
              <EarningsChart jobs={jobs} payments={state.payments} />
            </div>

            {(!me.photoId || !me.bank || me.verification.status === "unverified" || me.verification.status === "rejected") && (
              <div className={`${glass} flex flex-wrap items-center justify-between gap-4 p-5`}>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold/15 text-gold">
                    <Wallet className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <p className="font-bold">Finish your account setup</p>
                    <p className="text-sm text-muted">
                      {[!me.photoId && "add a profile photo", !me.bank && "add your payout account", (me.verification.status === "unverified" || me.verification.status === "rejected") && "get verified"]
                        .filter(Boolean)
                        .join(", ")
                        .replace(/^./, (c) => c.toUpperCase())}.
                    </p>
                  </div>
                </div>
                <Button variant="gold" onClick={() => setTab(!me.photoId ? "photos" : !me.bank ? "payout" : "verify")}>
                  Continue setup
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 lg:hidden">
              <SignOutButton />
            </div>
          </>
        )}

        {tab === "profile" && <ProfileSettings me={me} />}
        {tab === "photos" && <ProfilePhotos me={me} />}
        {tab === "payout" && <PayoutAccount me={me} />}
        {tab === "verify" && <VerificationSection me={me} />}
        {tab === "reviews" && <ReviewsSection me={me} />}
      </div>
    </div>
  );
}

function CustomerAccount() {
  const { state, viewer } = useStore();
  if (!viewer) return null;

  const mine = state.bookings.filter((b) => b.customerId === viewer.id);
  const open = mine.filter((b) => isOpen(b.status));
  const done = mine.filter((b) => b.status === "completed");
  const heldOrReleased = state.payments
    .filter((p) => p.status !== "refunded" && mine.some((b) => b.id === p.bookingId))
    .reduce((s, p) => s + p.amountKobo, 0);

  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="flex items-center gap-4">
          <Avatar name={viewer.name} size={60} />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-extrabold sm:text-3xl">{viewer.name}</h1>
              <BadgeCheck className="h-5 w-5 text-trust" aria-hidden />
            </div>
            <p className="text-sm text-slate">{viewer.email}</p>
          </div>
        </div>
        <SignOutButton />
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard tone="gold" label="Active jobs" value={open.length} hint="Pending quotes or in progress" />
        <StatCard label="Completed jobs" value={done.length} hint="Confirmed & closed" />
        <StatCard label="Protected spend" value={formatNaira(heldOrReleased)} hint="Held safely until confirmation" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/feeds" className="rounded-3xl border border-line bg-surface p-5 transition hover:border-gold/40">
          <Newspaper className="h-5 w-5 text-gold" aria-hidden />
          <p className="mt-3 font-extrabold text-ink">Community feeds</p>
          <p className="mt-1 text-xs text-muted">Post questions &amp; view craftsman updates</p>
        </Link>
        <Link href="/chat" className="rounded-3xl border border-line bg-surface p-5 transition hover:border-gold/40">
          <MessageSquare className="h-5 w-5 text-gold" aria-hidden />
          <p className="mt-3 font-extrabold text-ink">Messages</p>
          <p className="mt-1 text-xs text-muted">Chat with artisans safely inside Sabihand</p>
        </Link>
        <Link href="/jobs" className="rounded-3xl border border-line bg-surface p-5 transition hover:border-gold/40">
          <Briefcase className="h-5 w-5 text-gold" aria-hidden />
          <p className="mt-3 font-extrabold text-ink">Jobs &amp; quotes</p>
          <p className="mt-1 text-xs text-muted">Post an open job or review quotes</p>
        </Link>
        <Link href="/artisans" className="rounded-3xl border border-line bg-surface p-5 transition hover:border-gold/40">
          <Compass className="h-5 w-5 text-gold" aria-hidden />
          <p className="mt-3 font-extrabold text-ink">Find artisans</p>
          <p className="mt-1 text-xs text-muted">Browse verified trades near your area</p>
        </Link>
      </div>

      {mine.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold">Recent bookings</h2>
            <Link href="/jobs" className="text-sm font-bold text-gold hover:underline">See all in Jobs</Link>
          </div>
          {mine.slice(0, 4).map((b) => (
            <BookingRow
              key={b.id}
              b={b}
              artisanName={state.artisans.find((a) => a.id === b.artisanId)?.businessName ?? "Artisan"}
            />
          ))}
        </div>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-4 border-gold/30 p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <Lock className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-lg font-extrabold">Do you work with your hands?</h2>
            <p className="text-sm text-slate">Create a free artisan profile to quote on open jobs and get booked directly.</p>
          </div>
        </div>
        <LinkButton href="/artisan/join" variant="gold">Become an artisan</LinkButton>
      </Card>
    </div>
  );
}

function AccountContent() {
  const { me } = useStore();
  return me ? <ArtisanAccount me={me} /> : <CustomerAccount />;
}

export function AccountClient() {
  return (
    <SignedInOnly title="Sign in to open your account">
      <AccountContent />
    </SignedInOnly>
  );
}

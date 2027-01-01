"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CheckCheck,
  Plus,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { containsContactInfoWithHistory } from "@/lib/contact-guard";
import type { Trade } from "@/lib/types";
import { refreshUnread } from "@/lib/unread";
import { Avatar } from "./artisan-card";

interface Msg {
  id: string;
  seq: number;
  senderId: string;
  body: string;
  at: string;
  clientId: string | null;
  /** Local only: shown straight away, before the server has confirmed it. */
  state?: "sending" | "failed";
}

const MAX = 2000;
const CLUSTER_MS = 5 * 60 * 1000;

const QUICK_REPLIES = [
  "Hi, I am available to discuss this job now.",
  "Could you share a quick update on your schedule?",
  "Please review the quote on the job details page.",
];

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function sameCluster(a: Msg | undefined, b: Msg | undefined): boolean {
  if (!a || !b) return false;
  if (a.senderId !== b.senderId) return false;
  const da = new Date(a.at);
  const db = new Date(b.at);
  if (da.toDateString() !== db.toDateString()) return false;
  return Math.abs(db.getTime() - da.getTime()) <= CLUSTER_MS;
}

function bubbleRadius(mine: boolean, prevSame: boolean, nextSame: boolean): string {
  if (mine) {
    if (prevSame && nextSame) return "rounded-[22px] rounded-r-[8px]";
    if (prevSame) return "rounded-[22px] rounded-tr-[8px]";
    if (nextSame) return "rounded-[22px] rounded-br-[8px]";
    return "rounded-[22px]";
  }
  if (prevSame && nextSame) return "rounded-[22px] rounded-l-[8px]";
  if (prevSame) return "rounded-[22px] rounded-tl-[8px]";
  if (nextSame) return "rounded-[22px] rounded-bl-[8px]";
  return "rounded-[22px]";
}

export interface ChatPanelProps {
  bookingId: string;
  viewerId: string;
  otherName: string;
  readOnlyReason?: string;
  variant?: "embedded" | "threads";
  subtitle?: string;
  bookingHref?: string;
  otherTrade?: Trade;
  otherPhotoId?: string;
  otherVerified?: boolean;
  onBack?: () => void;
}

/**
 * Live Threads-style chat panel for one booking. Sending displays optimistically;
 * receiving uses a long-poll request so replies arrive immediately without refreshing.
 */
export function ChatPanel({
  bookingId,
  viewerId,
  otherName,
  readOnlyReason,
  variant = "embedded",
  subtitle,
  bookingHref,
  otherTrade,
  otherPhotoId,
  otherVerified = false,
  onBack,
}: ChatPanelProps) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [seen, setSeen] = useState(0);
  const [closed, setClosed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const cursor = useRef(0);
  const seenRef = useRef(0);

  const merge = useCallback((incoming: Msg[]) => {
    setMsgs((cur) => {
      const byClient = new Map(incoming.filter((m) => m.clientId).map((m) => [m.clientId!, m]));
      const known = new Set(cur.filter((m) => !m.state).map((m) => m.id));
      const kept = cur.filter((m) => !(m.state === "sending" && m.clientId && byClient.has(m.clientId)));
      const fresh = incoming.filter((m) => !known.has(m.id));
      return [...kept.filter((m) => !m.state), ...fresh, ...kept.filter((m) => m.state)].sort(
        (a, b) => (a.state ? 1 : 0) - (b.state ? 1 : 0) || a.seq - b.seq,
      );
    });
    for (const m of incoming) cursor.current = Math.max(cursor.current, m.seq);
  }, []);

  useEffect(() => {
    let stopped = false;
    const ctl = new AbortController();
    (async () => {
      let backoff = 0;
      while (!stopped) {
        if (document.visibilityState === "hidden") {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        const first = cursor.current === 0 && !loaded;
        try {
          const q = new URLSearchParams({
            after: String(cursor.current),
            seen: String(seenRef.current),
            read: "1",
          });
          if (cursor.current > 0) q.set("wait", "1");
          const res = await fetch(`/api/chat/${encodeURIComponent(bookingId)}?${q}`, {
            cache: "no-store",
            signal: ctl.signal,
          });
          if (!res.ok) {
            const j = (await res.json().catch(() => ({}))) as { error?: string };
            if (res.status === 401 || res.status === 404) return setError(j.error ?? "Chat not available.");
            throw new Error(j.error);
          }
          const j = (await res.json()) as { messages: Msg[]; seen: number; closed: boolean };
          backoff = 0;
          setError(null);
          setClosed(j.closed);
          seenRef.current = j.seen;
          setSeen(j.seen);
          if (j.messages.length > 0) {
            merge(j.messages);
            if (j.messages.some((m) => m.senderId !== viewerId)) refreshUnread();
          }
          if (first) setLoaded(true);
        } catch {
          if (stopped) return;
          backoff = Math.min(backoff ? backoff * 2 : 1000, 10000);
          await new Promise((r) => setTimeout(r, backoff));
        }
      }
    })();
    return () => {
      stopped = true;
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, viewerId, merge]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  async function deliver(m: Msg) {
    try {
      const res = await fetch(`/api/chat/${encodeURIComponent(bookingId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: m.body, clientId: m.clientId }),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: Msg; error?: string };
      if (!res.ok || !j.message) {
        setError(j.error ?? "Could not send that message.");
        return setMsgs((cur) =>
          cur.map((x) => (x.clientId === m.clientId && x.state ? { ...x, state: "failed" } : x)),
        );
      }
      setError(null);
      merge([j.message]);
    } catch {
      setMsgs((cur) =>
        cur.map((x) => (x.clientId === m.clientId && x.state ? { ...x, state: "failed" } : x)),
      );
    }
  }

  function send(override?: string) {
    const body = (override ?? text).trim();
    if (!body || body.length > MAX) return;
    const recentMine = msgs
      .filter((m) => m.senderId === viewerId && !m.state)
      .slice(-4)
      .map((m) => m.body);
    const contact = containsContactInfoWithHistory(body, recentMine);
    if (contact.blocked) {
      setError(contact.reason);
      return;
    }
    setError(null);
    setQuickOpen(false);
    const clientId = crypto.randomUUID();
    const m: Msg = {
      id: `local-${clientId}`,
      seq: Number.MAX_SAFE_INTEGER,
      senderId: viewerId,
      body,
      at: new Date().toISOString(),
      clientId,
      state: "sending",
    };
    stick.current = true;
    setMsgs((cur) => [...cur, m]);
    if (override === undefined) {
      setText("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
    }
    void deliver(m);
  }

  function retry(m: Msg) {
    setMsgs((cur) => cur.map((x) => (x.id === m.id ? { ...x, state: "sending" } : x)));
    void deliver(m);
  }

  const lastMine = [...msgs].reverse().find((m) => m.senderId === viewerId && !m.state);
  const disabled = Boolean(readOnlyReason) || closed;
  const isThreads = variant === "threads";

  return (
    <section
      aria-label={`Chat with ${otherName}`}
      className={
        isThreads
          ? "flex h-[100dvh] min-h-0 w-full flex-col bg-mist md:h-full"
          : "flex flex-col overflow-hidden rounded-3xl border border-line bg-solid"
      }
    >
      {/* Clean Threads Conversation Header */}
      <header className="flex h-16 flex-none items-center justify-between gap-3 border-b border-line/60 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to messages"
              className="flex h-11 w-11 flex-none items-center justify-center rounded-full text-ink transition hover:bg-white/[0.08] md:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <Avatar
            name={otherName}
            size={38}
            trade={otherTrade}
            photoId={otherPhotoId}
            verified={otherVerified}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-[15px] font-bold text-ink">{otherName}</h2>
              {otherVerified && <BadgeCheck className="h-4 w-4 flex-none text-link" aria-label="Verified" />}
            </div>
            <p className="truncate text-xs text-muted">
              {subtitle ?? "Sabihand protected chat · Contact guard active"}
            </p>
          </div>
        </div>

        <div className="flex flex-none items-center gap-2">
          {bookingHref ? (
            <Link
              href={bookingHref}
              aria-label="Open job and escrow details"
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-line/80 bg-white/[0.04] px-3.5 text-xs font-bold text-ink transition hover:bg-white/[0.1]"
            >
              <span className="hidden sm:inline">Job &amp; escrow</span>
              <span className="sm:hidden">Job</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-link" aria-hidden />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-verified">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              <span>Protected</span>
            </span>
          )}
        </div>
      </header>

      {/* Scrollable Threads Message Stream */}
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className={`flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3.5 py-4 sm:px-6 ${isThreads ? "" : "h-80 sm:h-96"}`}
        role="log"
        aria-live="polite"
      >
        {!loaded && !error && <p className="m-auto text-sm text-muted">Loading messages...</p>}

        {loaded && msgs.length === 0 && (
          <div className="m-auto flex max-w-xs flex-col items-center text-center">
            <Avatar
              name={otherName}
              size={64}
              trade={otherTrade}
              photoId={otherPhotoId}
              verified={otherVerified}
            />
            <p className="mt-3 text-base font-bold text-ink">{otherName}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Say hello and agree the job scope right here. External phone numbers and handles stay blocked automatically.
            </p>
          </div>
        )}

        {msgs.map((m, i) => {
          const mine = m.senderId === viewerId;
          const prev = msgs[i - 1];
          const next = msgs[i + 1];
          const newDay = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString();
          const prevSame = !newDay && sameCluster(prev, m);
          const nextSame = sameCluster(m, next);
          const isLastOfCluster = !nextSame;
          const isLastSent = lastMine?.id === m.id && !readOnlyReason;

          return (
            <div key={m.id} className={prevSame ? "" : "mt-3"}>
              {newDay && (
                <p className="my-3 text-center text-[11px] font-medium text-muted">
                  {dayLabel(m.at)}
                </p>
              )}

              <div className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
                {!mine && (
                  <div className="w-7 flex-none">
                    {isLastOfCluster && (
                      <Avatar
                        name={otherName}
                        size={26}
                        trade={otherTrade}
                        photoId={otherPhotoId}
                      />
                    )}
                  </div>
                )}

                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  title={clock(m.at)}
                  className={`max-w-[80%] px-4 py-2.5 text-[15px] leading-snug sm:max-w-[68%] ${bubbleRadius(
                    mine,
                    prevSame,
                    nextSame,
                  )} ${
                    mine
                      ? "border border-white/[0.06] bg-midnight-2 text-ink"
                      : "bg-white/[0.10] text-ink"
                  } ${m.state === "sending" ? "opacity-70" : ""}`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                </motion.div>
              </div>

              {(m.state === "sending" || m.state === "failed" || isLastSent || (isLastOfCluster && !mine)) && (
                <div
                  className={`mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-muted ${
                    mine ? "justify-end pr-1" : "justify-start pl-9"
                  }`}
                >
                  {m.state === "sending" ? (
                    <span>Sending...</span>
                  ) : m.state === "failed" ? (
                    <span className="font-semibold text-alert">
                      Not sent ·{" "}
                      <button type="button" onClick={() => retry(m)} className="underline">
                        Retry
                      </button>
                    </span>
                  ) : (
                    <>
                      <span>{clock(m.at)}</span>
                      {isLastSent && (
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold ${
                            seen >= m.seq ? "text-link" : "text-muted"
                          }`}
                        >
                          <span aria-hidden>·</span>
                          {seen >= m.seq ? (
                            <>
                              <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                              <span>Seen</span>
                            </>
                          ) : (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden />
                              <span>Delivered</span>
                            </>
                          )}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="border-t border-alert/25 bg-alert-soft px-4 py-2.5 text-xs font-semibold text-alert sm:px-6 sm:text-sm">
          {error}
        </p>
      )}

      {/* Quick Replies Drawer */}
      <AnimatePresence initial={false}>
        {quickOpen && !disabled && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex-none overflow-hidden border-t border-line/50 bg-mist"
          >
            <div className="px-3.5 py-2.5 sm:px-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">Quick replies</span>
                <button
                  type="button"
                  onClick={() => setQuickOpen(false)}
                  aria-label="Close quick replies"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted transition hover:bg-white/10 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {QUICK_REPLIES.map((reply) => (
                  <motion.button
                    key={reply}
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      setText(reply);
                      setQuickOpen(false);
                      textareaRef.current?.focus();
                    }}
                    className="rounded-full bg-[#1f1f21] px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-[#2a2a2d]"
                  >
                    {reply}
                  </motion.button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Threads Message Composer Bar */}
      {disabled ? (
        <p className="flex-none border-t border-line/60 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs text-slate sm:px-6 sm:text-sm">
          {readOnlyReason ?? "This conversation is closed because the request was declined or cancelled."}
        </p>
      ) : (
        <form
          className={`flex flex-none items-end gap-2.5 bg-mist px-3 pt-2.5 sm:px-5 ${
            isThreads ? "pb-[max(0.85rem,env(safe-area-inset-bottom))]" : "border-t border-line/40 pb-3"
          }`}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <button
            type="button"
            onClick={() => setQuickOpen((v) => !v)}
            aria-label="Quick replies"
            aria-expanded={quickOpen}
            className={`inline-flex h-11 w-11 flex-none items-center justify-center rounded-full transition ${
              quickOpen
                ? "bg-ink text-mist"
                : "bg-[#1f1f21] text-muted hover:bg-[#2a2a2d] hover:text-ink"
            }`}
          >
            <Plus className={`h-5 w-5 transition-transform duration-150 ${quickOpen ? "rotate-45" : ""}`} strokeWidth={1.6} aria-hidden />
          </button>

          <div className="flex min-h-11 flex-1 items-center gap-2 rounded-full bg-[#1f1f21] pl-5 pr-2 transition-colors focus-within:bg-[#262629]">
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 120)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              maxLength={MAX}
              placeholder="Message..."
              aria-label="Message"
              className="max-h-28 w-full resize-none bg-transparent py-2.5 text-[15px] leading-snug text-ink placeholder:text-muted focus:outline-none"
            />

            <AnimatePresence initial={false}>
              {text.trim().length > 0 && (
                <motion.button
                  type="submit"
                  aria-label="Send message"
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.5, opacity: 0 }}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: "spring", stiffness: 520, damping: 30 }}
                  className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-full bg-ink text-mist transition hover:bg-white"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </form>
      )}
    </section>
  );
}

/** A small count for the menu and request lists. */
export function UnreadPill({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span
      aria-label={`${n} unread ${n === 1 ? "message" : "messages"}`}
      className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-extrabold leading-5 text-midnight tabular-nums"
    >
      {n > 9 ? "9+" : n}
    </span>
  );
}

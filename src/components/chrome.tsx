"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Briefcase, Compass, Home, MessageSquare, Newspaper, Plus, Send, User } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useStore } from "@/lib/store";
import { useUnread } from "@/lib/unread";
import { FEEDS_REFRESH_EVENT } from "@/lib/feed-rank";
import { UnreadPill } from "./chat-panel";
import { adminSignOut } from "@/server/admin-auth/actions";

const PILL_SPRING = { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.8 };

/** The wordmark. On a dark page it switches to the light-on-midnight version by itself. */
export function Logo({ dark = false, width = 150 }: { dark?: boolean; width?: number }) {
  const height = Math.round(width * 0.1426);
  if (dark) return <Image src="/brand/wordmark-on-midnight.svg" alt="Sabihand" width={width} height={height} priority unoptimized />;
  return (
    <>
      <Image src="/brand/wordmark-light.svg" alt="Sabihand" width={width} height={height} priority unoptimized className="dark:hidden" />
      <Image src="/brand/wordmark-on-midnight.svg" alt="Sabihand" width={width} height={height} priority unoptimized className="hidden dark:block" />
    </>
  );
}

type NavItem = { href: string; label: string; icon: "feeds" | "chat" | "jobs" | "account" | "artisans" };

function NavIcon({ icon, className = "h-4 w-4" }: { icon: NavItem["icon"]; className?: string }) {
  switch (icon) {
    case "feeds":
      return <Newspaper className={className} aria-hidden />;
    case "chat":
      return <MessageSquare className={className} aria-hidden />;
    case "jobs":
      return <Briefcase className={className} aria-hidden />;
    case "account":
      return <User className={className} aria-hidden />;
    case "artisans":
      return <Compass className={className} aria-hidden />;
  }
}

/**
 * LinkedIn-style primary navigation:
 * - Signed-in users get Feeds, Chat, Jobs, Account (plus Find artisans for customers).
 * - Guests get Feeds, Jobs, and Find artisans so they can browse before signing up.
 */
function useDesktopNav(): NavItem[] {
  const { viewer, me } = useStore();
  if (!viewer) return [];
  const items: NavItem[] = [
    { href: "/feeds", label: "Feeds", icon: "feeds" },
    { href: "/chat", label: "Chat", icon: "chat" },
    { href: "/jobs", label: "Jobs", icon: "jobs" },
    { href: "/account", label: "Account", icon: "account" },
  ];
  if (!me) {
    items.splice(3, 0, { href: "/artisans", label: "Artisans", icon: "artisans" });
  }
  return items;
}

function ThreadsSendIcon({ active }: { active: boolean }) {
  if (active) {
    return (
      <svg viewBox="0 0 28 24" className="h-[23px] w-[26px]" aria-hidden>
        <path
          d="M5.2 5.4c-.6-1.4.8-2.8 2.2-2.2l16.2 7c1.6.7 1.6 3 0 3.7l-16.2 7c-1.4.6-2.8-.8-2.2-2.2l2.6-6.2a1.3 1.3 0 0 1 0-1L5.2 5.4Z"
          fill="#e3a92b"
          transform="translate(1.4, 2.2)"
        />
        <path
          d="M4.6 4.4c-.6-1.4.8-2.8 2.2-2.2l15.8 6.9c1.6.7 1.6 3 0 3.7L6.8 19.7c-1.4.6-2.8-.8-2.2-2.2l2.1-4.8h8.1a.9.9 0 1 0 0-1.8H6.7L4.6 4.4Z"
          fill="#f5f5f7"
        />
      </svg>
    );
  }
  return <Send className="h-[22px] w-[22px]" strokeWidth={1.9} aria-hidden />;
}

/** Hidden on the sign-in hand-over screen and admin area. */
const bare = (path: string) => path.startsWith("/admin") || path.startsWith("/continue");
const authRoute = (path: string) => path.startsWith("/auth");
const chatRoute = (path: string) => path === "/chat";

/** Policy pages are for reading: no role menu or account menu, just the logo and a way back. */
const LEGAL = ["/terms", "/privacy", "/disputes"];
const legal = (path: string) => LEGAL.includes(path);

/** Main viewport wrapper: full-bleed 100dvh workspace on signed-in /chat, standard container everywhere else. */
export function MainFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { viewer } = useStore();
  if (viewer && chatRoute(path)) {
    return <main className="min-h-[100dvh] w-full overflow-x-clip bg-mist">{children}</main>;
  }
  return <main className="mx-auto min-h-[100svh] w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 md:pb-24 md:pt-8">{children}</main>;
}

function Avatar({ name, image }: { name: string; image?: string }) {
  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" width={36} height={36} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-9 w-9 rounded-full object-cover" />;
  }
  return <span className="flex h-9 w-9 items-center justify-center rounded-full bg-midnight font-display text-sm font-extrabold text-gold">{name.trim()[0]?.toUpperCase()}</span>;
}

function AccountMenu({ guestView = false }: { guestView?: boolean }) {
  const { viewer, me } = useStore();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!viewer || guestView) {
    return (
      <div className="flex items-center gap-2">
        <a href="/auth/sign-in" className="hidden min-h-10 items-center whitespace-nowrap rounded-full px-4 text-[13px] font-extrabold uppercase tracking-wide text-ink transition hover:bg-white/10 active:scale-95 sm:inline-flex">
          Sign in
        </a>
        <motion.a
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          href="/auth/sign-up"
          className="inline-flex min-h-10 items-center whitespace-nowrap rounded-full bg-gold px-4 text-[13px] font-extrabold uppercase tracking-wide text-midnight transition hover:brightness-110 sm:px-5"
        >
          Get started
        </motion.a>
      </div>
    );
  }
  return (
    <div className="relative" ref={menuRef}>
      <motion.button
        whileTap={{ scale: 0.94 }}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Account menu for ${viewer.name}`}
        className="flex min-h-10 items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.04] py-0.5 pl-0.5 pr-3 transition hover:border-white/30 hover:bg-white/[0.08]"
      >
        <Avatar name={viewer.name} image={viewer.image} />
        <span className="hidden max-w-28 truncate text-sm font-bold lg:inline">{viewer.name}</span>
        <motion.span aria-hidden animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} className="text-xs text-muted">
          ▾
        </motion.span>
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-12 z-40 w-64 origin-top-right rounded-2xl border border-white/[0.11] bg-[#141416]/98 p-2 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.9)] backdrop-blur-2xl"
          >
            <div className="border-b border-line px-3 py-2">
              <p className="truncate font-bold">{viewer.name}</p>
              <p className="truncate text-sm text-muted">{viewer.email}</p>
            </div>
            <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="mt-1 block rounded-xl px-3 py-2 text-sm font-bold transition hover:bg-white/5">Account overview</Link>
            <Link role="menuitem" href="/feeds" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold transition hover:bg-white/5">Feeds</Link>
            <Link role="menuitem" href="/chat" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold transition hover:bg-white/5">Chat</Link>
            <Link role="menuitem" href="/jobs" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold transition hover:bg-white/5">Jobs</Link>
            {me ? (
              <Link role="menuitem" href={`/artisans/${me.id}`} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold transition hover:bg-white/5">Public artisan profile</Link>
            ) : (
              <Link role="menuitem" href="/artisan/join" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold text-gold transition hover:bg-white/5">Offer your services</Link>
            )}
            <button
              role="menuitem"
              onClick={async () => {
                await Promise.allSettled([authClient.signOut(), viewer.isAdmin ? adminSignOut() : Promise.resolve()]);
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                window.location.href = "/";
              }}
              className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-alert transition hover:bg-alert-soft"
            >
              Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Header() {
  const path = usePathname();
  const router = useRouter();
  const items = useDesktopNav();
  const { viewer } = useStore();
  const unread = useUnread();
  const [scrolled, setScrolled] = useState(false);
  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, "change", (latest) => {
    const next = latest > 12;
    if (next !== scrolled) setScrolled(next);
  });

  const active = (href: string) => path === href || path.startsWith(href + "/");
  const handleFeedsTap = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (path === "/feeds") {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent(FEEDS_REFRESH_EVENT));
    }
  };

  if (bare(path)) return null;

  const pillSurface = scrolled
    ? "border-white/[0.15] bg-[#141416]/98 shadow-[0_18px_48px_-6px_rgba(0,0,0,0.96)]"
    : "border-white/[0.11] bg-[#141416]/92 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.88)]";

  if (legal(path)) {
    return (
      <header className="pointer-events-none sticky top-0 z-30 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
        <div className={`pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border py-2 pl-5 pr-2 backdrop-blur-2xl transition-colors duration-200 ${pillSurface}`}>
          <Link href="/" aria-label="Sabihand home"><Logo width={132} /></Link>
          <button
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
            className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 px-4 text-sm font-bold text-slate transition hover:text-white active:scale-95"
          >
            <span aria-hidden>←</span> Back
          </button>
        </div>
      </header>
    );
  }

  const isThreadsChat = Boolean(viewer && chatRoute(path));

  return (
    <>
      {!isThreadsChat && (
        <header className="pointer-events-none sticky top-0 z-30 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
          <div className={`pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border py-2 pl-4 pr-2 backdrop-blur-2xl transition-all duration-200 sm:pl-5 ${pillSurface}`}>
            <Link
              href={viewer ? "/feeds" : "/"}
              onClick={viewer ? handleFeedsTap : undefined}
              aria-label="Sabihand home"
              className="flex-none shrink-0 transition active:scale-95"
            >
              <Logo width={132} />
            </Link>

            {items.length > 0 && (
              <nav className="hidden items-center gap-1 rounded-full border border-white/10 bg-[#17191f]/90 p-1 md:flex" aria-label="Main">
                {items.map((i) => {
                  const isChat = i.href === "/chat";
                  const count = isChat && viewer ? unread.total : 0;
                  const on = active(i.href);
                  return (
                    <Link
                      key={i.href}
                      href={i.href}
                      onClick={i.href === "/feeds" ? handleFeedsTap : undefined}
                      aria-current={on ? "page" : undefined}
                      className={`relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-extrabold uppercase tracking-wide transition ${on ? "text-[#141519]" : "text-slate hover:text-white"}`}
                    >
                      {on && (
                        <motion.span
                          layoutId="desktop-nav-pill"
                          transition={PILL_SPRING}
                          aria-hidden
                          className="absolute inset-0 rounded-full bg-white shadow-sm"
                        />
                      )}
                      <NavIcon icon={i.icon} className="relative z-10 h-4 w-4" />
                      <span className="relative z-10">{i.label}</span>
                      {count > 0 && (
                        <span className="relative z-10">
                          <UnreadPill n={count} />
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            )}

            <div className="flex shrink-0 items-center gap-1">
              <AccountMenu />
            </div>
          </div>
        </header>
      )}

      {viewer && !authRoute(path) && (
        <nav
          aria-label="Mobile navigation"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden [[data-chat-thread=open]_&]:hidden"
        >
          <ul className="pointer-events-auto mx-auto grid h-[62px] max-w-[390px] grid-cols-5 items-center gap-0.5 rounded-full border border-white/[0.11] bg-[#141416]/95 p-1.5 shadow-[0_16px_44px_-8px_rgba(0,0,0,0.92)] backdrop-blur-2xl">
            <li className="h-full">
              <Link
                href="/feeds"
                onClick={handleFeedsTap}
                aria-label="Feeds"
                aria-current={active("/feeds") ? "page" : undefined}
                className="relative flex h-full w-full items-center justify-center rounded-full text-ink transition active:scale-90"
              >
                {active("/feeds") && (
                  <motion.span layoutId="mobile-dock-pill" transition={PILL_SPRING} aria-hidden className="absolute inset-0 rounded-full bg-white/[0.13]" />
                )}
                <Home className={`relative z-10 h-[23px] w-[23px] ${active("/feeds") ? "text-ink" : "text-ink/80"}`} strokeWidth={active("/feeds") ? 2.4 : 1.9} aria-hidden />
              </Link>
            </li>

            <li className="h-full">
              <Link
                href="/chat"
                aria-label="Messages"
                aria-current={active("/chat") ? "page" : undefined}
                className="relative flex h-full w-full items-center justify-center rounded-full text-ink transition active:scale-90"
              >
                {active("/chat") && (
                  <motion.span layoutId="mobile-dock-pill" transition={PILL_SPRING} aria-hidden className="absolute inset-0 rounded-full bg-white/[0.13]" />
                )}
                <span className="relative z-10">
                  <ThreadsSendIcon active={active("/chat")} />
                </span>
                <AnimatePresence>
                  {unread.total > 0 && (
                    <motion.span
                      key={unread.total}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.5, opacity: 0 }}
                      transition={PILL_SPRING}
                      aria-label={`${unread.total} unread messages`}
                      className="absolute right-3 top-1.5 z-20 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold leading-none text-midnight tabular-nums"
                    >
                      {unread.total > 9 ? "9+" : unread.total}
                    </motion.span>
                  )}
                </AnimatePresence>
              </Link>
            </li>

            <li className="h-full">
              <Link
                href="/feeds?compose=1"
                aria-label="Create a post"
                className="flex h-full w-full items-center justify-center rounded-full text-ink transition hover:bg-white/[0.06] active:scale-90"
              >
                <Plus className="h-[25px] w-[25px]" strokeWidth={2.2} aria-hidden />
              </Link>
            </li>

            <li className="h-full">
              <Link
                href="/jobs"
                aria-label="Jobs"
                aria-current={active("/jobs") ? "page" : undefined}
                className="relative flex h-full w-full items-center justify-center rounded-full text-ink transition active:scale-90"
              >
                {active("/jobs") && (
                  <motion.span layoutId="mobile-dock-pill" transition={PILL_SPRING} aria-hidden className="absolute inset-0 rounded-full bg-white/[0.13]" />
                )}
                <Briefcase className={`relative z-10 h-[22px] w-[22px] ${active("/jobs") ? "text-ink" : "text-ink/80"}`} strokeWidth={active("/jobs") ? 2.4 : 1.9} aria-hidden />
              </Link>
            </li>

            <li className="h-full">
              <Link
                href="/account"
                aria-label="Account"
                aria-current={active("/account") ? "page" : undefined}
                className="relative flex h-full w-full items-center justify-center rounded-full text-ink transition active:scale-90"
              >
                {active("/account") && (
                  <motion.span layoutId="mobile-dock-pill" transition={PILL_SPRING} aria-hidden className="absolute inset-0 rounded-full bg-white/[0.13]" />
                )}
                <User className={`relative z-10 h-[23px] w-[23px] ${active("/account") ? "text-ink" : "text-ink/80"}`} strokeWidth={active("/account") ? 2.4 : 1.9} aria-hidden />
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </>
  );
}

export function Footer() {
  const path = usePathname();
  const { viewer, me } = useStore();
  if (bare(path) || authRoute(path) || (viewer && chatRoute(path))) return null;
  const customer = !me;
  const artisan = !viewer || Boolean(me);
  return (
    <footer className={`border-t border-line bg-surface ${viewer ? "pb-20 md:pb-0" : ""}`}>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-[1.4fr_1fr_1fr] sm:px-6">
        <div>
          <Logo width={128} />
          <p className="mt-4 max-w-xs text-sm text-slate">Trusted hands, near you. Verified plumbers, electricians, tailors and carpenters, with the price agreed before the work starts.</p>
        </div>
        {customer && (
          <div>
            <h2 className="font-display text-sm font-extrabold uppercase tracking-widest text-muted">Explore</h2>
            <ul className="mt-3 space-y-2 text-sm font-semibold">
              <li><Link href="/feeds" className="hover:text-link">Community feeds</Link></li>
              <li><Link href="/jobs" className="hover:text-link">Open jobs</Link></li>
              <li><Link href="/artisans" className="hover:text-link">Find an artisan</Link></li>
              {viewer && <li><Link href="/chat" className="hover:text-link">Chat inbox</Link></li>}
            </ul>
          </div>
        )}
        {artisan && (
          <div>
            <h2 className="font-display text-sm font-extrabold uppercase tracking-widest text-muted">Artisans</h2>
            <ul className="mt-3 space-y-2 text-sm font-semibold">
              {me ? (
                <>
                  <li><Link href="/account" className="hover:text-link">Account &amp; overview</Link></li>
                  <li><Link href="/jobs" className="hover:text-link">Jobs &amp; quotes</Link></li>
                  <li><Link href={`/artisans/${me.id}`} className="hover:text-link">My public profile</Link></li>
                </>
              ) : (
                <li><Link href="/artisan/join" className="hover:text-link">Create your profile</Link></li>
              )}
            </ul>
          </div>
        )}
      </div>
      <div className="border-t border-line px-4 py-5 text-center text-[13px] text-muted">
        <p>© 2026 Sabihand · Serving all 36 states and the FCT</p>
        <p className="mt-2 flex justify-center gap-4 font-semibold">
          <Link href="/terms" className="hover:text-link">Terms</Link>
          <Link href="/privacy" className="hover:text-link">Privacy</Link>
          <Link href="/disputes" className="hover:text-link">Disputes</Link>
        </p>
      </div>
    </footer>
  );
}

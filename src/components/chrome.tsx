"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Briefcase, Compass, Home, MessageSquare, Newspaper, Plus, Send, User } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useStore } from "@/lib/store";
import { useUnread } from "@/lib/unread";
import { UnreadPill } from "./chat-panel";
import { adminSignOut } from "@/server/admin-auth/actions";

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

const MOBILE_TABS: NavItem[] = [
  { href: "/feeds", label: "Feeds", icon: "feeds" },
  { href: "/chat", label: "Chat", icon: "chat" },
  { href: "/jobs", label: "Jobs", icon: "jobs" },
  { href: "/account", label: "Account", icon: "account" },
];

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
  if (!viewer || guestView) {
    return (
      <div className="flex items-center gap-2">
        <a href="/auth/sign-in" className="hidden min-h-10 items-center whitespace-nowrap rounded-full px-4 text-[13px] font-extrabold uppercase tracking-wide text-ink hover:bg-white/10 sm:inline-flex">
          Sign in
        </a>
        <a href="/auth/sign-up" className="inline-flex min-h-10 items-center whitespace-nowrap rounded-full bg-gold px-4 text-[13px] font-extrabold uppercase tracking-wide text-midnight transition hover:brightness-110 sm:px-5">
          Get started
        </a>
      </div>
    );
  }
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" aria-label={`Account menu for ${viewer.name}`} className="flex min-h-10 items-center gap-2 rounded-full border-2 border-line py-0.5 pl-0.5 pr-3 hover:border-ink">
        <Avatar name={viewer.name} image={viewer.image} />
        <span className="hidden max-w-28 truncate text-sm font-bold lg:inline">{viewer.name}</span>
        <span aria-hidden className="text-xs text-muted">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-line bg-solid p-2 shadow-xl" onMouseLeave={() => setOpen(false)}>
          <div className="border-b border-line px-3 py-2">
            <p className="truncate font-bold">{viewer.name}</p>
            <p className="truncate text-sm text-muted">{viewer.email}</p>
          </div>
          <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="mt-1 block rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/5">Account overview</Link>
          <Link role="menuitem" href="/feeds" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/5">Feeds</Link>
          <Link role="menuitem" href="/chat" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/5">Chat</Link>
          <Link role="menuitem" href="/jobs" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/5">Jobs</Link>
          {me ? (
            <Link role="menuitem" href={`/artisans/${me.id}`} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/5">Public artisan profile</Link>
          ) : (
            <Link role="menuitem" href="/artisan/join" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm font-bold text-gold hover:bg-white/5">Offer your services</Link>
          )}
          <button
            role="menuitem"
            onClick={async () => {
              await Promise.allSettled([authClient.signOut(), viewer.isAdmin ? adminSignOut() : Promise.resolve()]);
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.href = "/";
            }}
            className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-alert hover:bg-alert-soft"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const path = usePathname();
  const router = useRouter();
  const items = useDesktopNav();
  const { viewer } = useStore();
  const unread = useUnread();

  const active = (href: string) => path === href || path.startsWith(href + "/");

  if (bare(path)) return null;

  if (legal(path)) {
    return (
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border border-white/10 bg-black/60 py-2 pl-5 pr-2 backdrop-blur-xl">
          <Link href="/" aria-label="Sabihand home"><Logo width={132} /></Link>
          <button
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
            className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 px-4 text-sm font-bold text-slate hover:text-white"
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
        <header className="z-30 px-3 pt-3 md:sticky md:top-0 sm:px-6">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border border-white/10 bg-black/65 py-2 pl-4 pr-2 shadow-[0_10px_40px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:pl-5">
            <Link href={viewer ? "/feeds" : "/"} aria-label="Sabihand home" className="flex-none shrink-0">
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
                      aria-current={on ? "page" : undefined}
                      className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-extrabold uppercase tracking-wide transition ${on ? "bg-white text-[#141519] shadow-sm" : "text-slate hover:text-white"}`}
                    >
                      <NavIcon icon={i.icon} className="h-4 w-4" />
                      <span>{i.label}</span>
                      {count > 0 && <UnreadPill n={count} />}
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

      {viewer && !authRoute(path) && isThreadsChat && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden [[data-chat-thread=open]_&]:hidden"
        >
          <ul className="mx-auto grid h-[58px] max-w-sm grid-cols-5 items-center rounded-full border border-white/[0.12] bg-[#131417]/92 px-1.5 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
            <li className="flex h-full items-center justify-center">
              <Link href="/feeds" aria-label="Feeds" className="inline-flex h-11 w-14 items-center justify-center rounded-full text-slate transition hover:text-ink">
                <Home className="h-[22px] w-[22px]" aria-hidden />
              </Link>
            </li>
            <li className="flex h-full items-center justify-center">
              <Link
                href="/chat"
                aria-label="Messages"
                aria-current="page"
                className="relative inline-flex h-11 w-14 items-center justify-center rounded-full bg-white/[0.12] text-ink transition"
              >
                <Send className="h-[21px] w-[21px]" aria-hidden />
                {unread.total > 0 && (
                  <span
                    aria-label={`${unread.total} unread messages`}
                    className="absolute right-2.5 top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold leading-none text-midnight tabular-nums"
                  >
                    {unread.total > 9 ? "9+" : unread.total}
                  </span>
                )}
              </Link>
            </li>
            <li className="flex h-full items-center justify-center">
              <Link href="/feeds?compose=1" aria-label="Create post" className="inline-flex h-11 w-14 items-center justify-center rounded-full text-ink transition hover:bg-white/[0.08]">
                <Plus className="h-[24px] w-[24px] stroke-[2.2]" aria-hidden />
              </Link>
            </li>
            <li className="flex h-full items-center justify-center">
              <Link href="/jobs" aria-label="Jobs" className="inline-flex h-11 w-14 items-center justify-center rounded-full text-slate transition hover:text-ink">
                <Briefcase className="h-[21px] w-[21px]" aria-hidden />
              </Link>
            </li>
            <li className="flex h-full items-center justify-center">
              <Link href="/account" aria-label="Account" className="inline-flex h-11 w-14 items-center justify-center rounded-full text-slate transition hover:text-ink">
                <User className="h-[22px] w-[22px]" aria-hidden />
              </Link>
            </li>
          </ul>
        </nav>
      )}

      {viewer && !authRoute(path) && !isThreadsChat && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
        >
          <ul className="mx-auto grid h-[66px] max-w-md grid-cols-5 items-center rounded-2xl border border-white/10 bg-[#17191f]/95 px-1 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.85)] backdrop-blur-xl">
            {MOBILE_TABS.slice(0, 2).map((tab) => {
              const on = active(tab.href);
              const count = tab.href === "/chat" ? unread.total : 0;
              return (
                <li key={tab.href} className="flex h-full items-center justify-center">
                  <Link
                    href={tab.href}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-full w-full flex-col items-center justify-center gap-1 whitespace-nowrap px-1 text-[11px] font-bold tracking-wide transition ${on ? "text-white" : "text-slate hover:text-white"}`}
                  >
                    <span className={`relative inline-flex h-7 items-center justify-center rounded-full px-3.5 transition ${on ? "bg-white text-[#141519] shadow-sm" : ""}`}>
                      <NavIcon icon={tab.icon} className="h-[18px] w-[18px]" />
                      {count > 0 && (
                        <span
                          aria-label={`${count} unread messages`}
                          className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold leading-none text-midnight"
                        >
                          {count > 9 ? "9+" : count}
                        </span>
                      )}
                    </span>
                    <span>{tab.label}</span>
                  </Link>
                </li>
              );
            })}

            <li className="flex h-full flex-col items-center justify-center">
              <Link
                href="/feeds?compose=1"
                aria-label="Create a post"
                className="flex flex-col items-center justify-center"
              >
                <span className="-mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#141519] shadow-[0_10px_24px_-4px_rgba(0,0,0,0.75)] ring-4 ring-[#08090c] transition hover:bg-gold active:scale-95">
                  <Plus className="h-5 w-5 stroke-[2.5]" aria-hidden />
                </span>
                <span className="mt-1 text-[11px] font-bold tracking-wide text-slate">Post</span>
              </Link>
            </li>

            {MOBILE_TABS.slice(2).map((tab) => {
              const on = active(tab.href);
              return (
                <li key={tab.href} className="flex h-full items-center justify-center">
                  <Link
                    href={tab.href}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-full w-full flex-col items-center justify-center gap-1 whitespace-nowrap px-1 text-[11px] font-bold tracking-wide transition ${on ? "text-white" : "text-slate hover:text-white"}`}
                  >
                    <span className={`inline-flex h-7 items-center justify-center rounded-full px-3.5 transition ${on ? "bg-white text-[#141519] shadow-sm" : ""}`}>
                      <NavIcon icon={tab.icon} className="h-[18px] w-[18px]" />
                    </span>
                    <span>{tab.label}</span>
                  </Link>
                </li>
              );
            })}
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

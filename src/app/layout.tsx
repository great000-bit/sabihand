import type { Metadata, Viewport } from "next";
import { Space_Grotesk } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import { LaunchSplash } from "@/components/launch-splash";
import { Header, Footer, MainFrame } from "@/components/chrome";
import { Suspense } from "react";
import { AosInit } from "@/components/aos-init";
import { ScrollTop } from "@/components/scroll-top";
import { getViewer } from "@/server/session";
import { loadAll, visibleTo } from "@/server/repo";
import { ensureV2Tables } from "@/server/social";
import { dbConfigured } from "@/server/db";
import { withTimeout } from "@/lib/auth/timeout";
import { paystackEnabled } from "@/server/paystack";
import { SEED_ARTISANS, SEED_REVIEWS } from "@/lib/community-seed";
import type { AppState } from "@/lib/types";

// One typeface for the whole site, the same as the logo.
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk" });

export const metadata: Metadata = {
  title: { default: "Sabihand: trusted artisans near you", template: "%s | Sabihand" },
  description: "Find a verified artisan anywhere in Nigeria, see the price before you book, and pay safely.",
};

export const viewport: Viewport = { themeColor: "#050506", colorScheme: "dark", width: "device-width", initialScale: 1 };

// Every page depends on who is signed in, so nothing here can be prerendered.
export const dynamic = "force-dynamic";

const EMPTY: AppState = { artisans: [], bookings: [], payments: [], reviews: [], reports: [] };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  let state: AppState = { ...EMPTY, artisans: SEED_ARTISANS, reviews: SEED_REVIEWS };
  let dataAvailable = true;
  if (dbConfigured) {
    dataAvailable = false;
    try {
      // Database provisioning and reads must never hold the entire application shell
      // indefinitely. If Neon is slow or unavailable, render the public app with its
      // bundled starter data and let the next request retry the database.
      state = await withTimeout(
        (async () => {
          await ensureV2Tables();
          return visibleTo((await loadAll()).state, viewer);
        })(),
        5_000,
        "marketplace bootstrap",
      );
      dataAvailable = true;
    } catch (e) {
      console.error("could not load marketplace data", e);
    }
  }
  return (
    <html lang="en" className={spaceGrotesk.variable} data-theme="dark">
      <body>
        <LaunchSplash />
        <StoreProvider state={state} viewer={viewer} config={{ paymentsEnabled: paystackEnabled(), dataAvailable }}>
          <AosInit />
          <Suspense fallback={null}>
            <ScrollTop />
          </Suspense>
          <Header />
          {/* At least a full screen tall: the footer always starts below the fold, so it can never show on its own while a page opens. */}
          <MainFrame>{children}</MainFrame>
          <Footer />
        </StoreProvider>
      </body>
    </html>
  );
}

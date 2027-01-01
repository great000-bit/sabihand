"use client";

import AOS from "aos";
import "aos/dist/aos.css";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Scroll reveals across marketing and feed pages. Marked elements use data-aos. Skipped for reduced motion. */
export function AosInit() {
  const pathname = usePathname();

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    AOS.init({
      duration: 560,
      easing: "ease-out-cubic",
      once: true,
      offset: 40,
      disable: reduced,
    });
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const raf = window.requestAnimationFrame(() => {
      AOS.refresh();
    });
    const timer = window.setTimeout(() => {
      AOS.refresh();
    }, 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [pathname]);

  return null;
}

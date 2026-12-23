import { useEffect, type MouseEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

const HEADER_OFFSET = 80;

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Each route starts at the top, as a new page would.
export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  return null;
}

// Glides to a section on the same page and moves keyboard focus there.
// It scrolls this window only, so a page shown inside a frame never moves the page around it.
export function SectionLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(to);
    if (!target) return;
    e.preventDefault();
    const top = target.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET;
    window.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  };
  return <a href={`#${to}`} className={className} onClick={go}>{children}</a>;
}

// Fades sections in as they reach the view. Content stays visible when motion is reduced
// or the observer is missing, because the hiding rule only applies under html.motion.
export function useReveal() {
  useEffect(() => {
    const root = document.documentElement;
    if (prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const items = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const fold = window.innerHeight;
    for (const el of items) if (el.getBoundingClientRect().top < fold) el.classList.add("in");
    root.classList.add("motion");
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.08 },
    );
    for (const el of items) if (!el.classList.contains("in")) io.observe(el);
    return () => { io.disconnect(); root.classList.remove("motion"); };
  }, []);
}

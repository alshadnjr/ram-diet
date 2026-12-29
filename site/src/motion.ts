import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import { $ } from "./dom.ts";

gsap.registerPlugin(ScrollTrigger, SplitText);

export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mouse = matchMedia("(hover: hover) and (pointer: fine)").matches;
let lenis: Lenis | null = null;

export function goTo(id: string) {
  if (lenis) lenis.scrollTo($(id), { duration: 1.1 });
  else $(id).scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}

/** Everything that moves with the page. `onStory` gets how far the story has gone, from 0 to 1. */
export async function motion(onStory: (progress: number) => void) {
  // The bar steps aside while reading down, and returns on the way up.
  let last = 0;
  const bar = $("bar");
  addEventListener(
    "scroll",
    () => {
      const y = scrollY;
      bar.classList.toggle("solid", y > 40);
      if (Math.abs(y - last) < 6) return;
      bar.classList.toggle("away", y > last && y > 300);
      last = y;
    },
    { passive: true },
  );
  if (calm) return;

  if (mouse) {
    lenis = new Lenis({ anchors: true, lerp: 0.12 });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((time) => lenis?.raf(time * 1000));
    magnets();
  }
  gsap.ticker.lagSmoothing(0);

  // Lines are measured, so the font has to be there first. A slow font must not hold the page back.
  await Promise.race([document.fonts.load("900 80px 'Libre Franklin Variable'"), new Promise((done) => setTimeout(done, 1200))]);

  // Nothing waits unseen for its turn: words are there from the start, and only move into place.
  for (const id of ["#board-title", "#yours-title"])
    SplitText.create(id, {
      type: "lines",
      autoSplit: true,
      onSplit: (self) => gsap.from(self.lines, { y: 56, duration: 0.9, ease: "power4.out", stagger: 0.09, scrollTrigger: { trigger: id, start: "top 88%", once: true } }),
    });
  gsap.from(".trust article", { y: 40, duration: 0.8, ease: "power3.out", stagger: 0.1, scrollTrigger: { trigger: ".trust", start: "top 88%", once: true } });
  gsap.to(".words", { yPercent: -14, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });
  // The name at the end is squeezed flat, and stands up as you arrive.
  gsap.from(".huge", { scaleY: 0.12, ease: "none", scrollTrigger: { trigger: "footer", start: "top bottom", end: "bottom bottom", scrub: true } });

  const steps = gsap.utils.toArray<HTMLElement>(".steps li");
  ScrollTrigger.create({
    trigger: ".how",
    start: "top top",
    end: "bottom bottom",
    onUpdate: (self) => {
      onStory(self.progress);
      const now = self.progress < 0.3 ? 0 : self.progress < 0.68 ? 1 : 2;
      steps.forEach((step, i) => {
        step.classList.toggle("on", i === now);
      });
    },
  });
  steps[0]?.classList.add("on");
}

/** The big buttons lean towards the mouse a little, so they are easier to hit. */
function magnets() {
  for (const target of document.querySelectorAll<HTMLElement>("[data-magnetic]")) {
    const x = gsap.quickTo(target, "x", { duration: 0.4, ease: "power3" });
    const y = gsap.quickTo(target, "y", { duration: 0.4, ease: "power3" });
    target.addEventListener("pointermove", (event) => {
      const box = target.getBoundingClientRect();
      x((event.clientX - box.left - box.width / 2) * 0.2);
      y((event.clientY - box.top - box.height / 2) * 0.28);
    });
    target.addEventListener("pointerleave", () => {
      x(0);
      y(0);
    });
  }
}

/* ==========================================================================
   motion.js — vinyl physics, scroll reveals, the hero aperture transition.

   One rAF loop drives every record on the page. Rotation follows scroll
   velocity with inertia, then settles back to a slow idle — it is never bound
   directly to scrollY.
   ========================================================================== */

import { prefersReducedMotion, $, $$ } from './ui.js';

const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
const hasGsap = Boolean(gsap && ScrollTrigger);

if (hasGsap) gsap.registerPlugin(ScrollTrigger);

/* ==========================================================================
   vinyl rotation engine
   ========================================================================== */

const IDLE_DPS = 7;        // degrees per second when nothing is happening
const VEL_TO_DPS = 0.62;   // scroll px/ms → extra degrees per second
const MAX_DPS = 1400;
const EASING = 0.075;      // lerp factor, gives the record its inertia

const spinners = [];
let rotation = 0;
let currentDps = IDLE_DPS;
let targetDps = IDLE_DPS;
let rafId = 0;
let running = false;

let lastY = window.scrollY;
let lastT = performance.now();

function onScroll() {
  const now = performance.now();
  const dt = Math.max(1, now - lastT);
  const dy = window.scrollY - lastY;
  // px per ms, signed: scrolling up spins the record the other way
  const v = dy / dt;
  targetDps = clamp(IDLE_DPS + v * 1000 * VEL_TO_DPS, -MAX_DPS, MAX_DPS);
  lastY = window.scrollY;
  lastT = now;
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

let globalBound = false;

function tick(now) {
  const dt = Math.min(64, now - (tick.prev || now));
  tick.prev = now;

  // with no fresh scroll input the target decays back to the idle spin
  targetDps += (IDLE_DPS - targetDps) * 0.06;
  currentDps += (targetDps - currentDps) * EASING;
  rotation += (currentDps * dt) / 1000;

  for (const s of spinners) {
    if (!s.visible) continue;
    s.el.style.transform = `rotate(${rotation * s.speed}deg)`;
  }

  rafId = requestAnimationFrame(tick);
}

function start() {
  if (running) return;
  running = true;
  tick.prev = 0;
  rafId = requestAnimationFrame(tick);
}

function stop() {
  running = false;
  cancelAnimationFrame(rafId);
}

/** Register every record on the page, and only animate the visible ones. */
export function initVinyl(root = document) {
  if (prefersReducedMotion()) return;

  const els = $$('[data-spin]:not([data-spin="off"])', root).filter((el) => !el.dataset.spinBound);
  if (!els.length) return;

  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const rec = spinners.find((s) => s.el === e.target);
        if (rec) rec.visible = e.isIntersecting;
      });
      const anyVisible = spinners.some((s) => s.visible);
      if (anyVisible) start(); else stop();
    }, { rootMargin: '120px' })
    : null;

  els.forEach((el) => {
    el.dataset.spinBound = '1';
    const rec = { el, speed: parseFloat(el.dataset.speed) || 1, visible: !io };
    spinners.push(rec);
    io?.observe(el);
  });

  // Bound once for the page, not once per call. The old guard read a dataset
  // flag nothing ever wrote, so every "Prikazi jos" on the catalogue added
  // another scroll listener and another visibilitychange listener — and with
  // several of them sharing lastT, each extra one saw dt near zero and threw
  // the velocity reading to its ceiling.
  if (!globalBound) {
    globalBound = true;
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else if (spinners.some((s) => s.visible)) start();
    });
  }
  if (!io) start();
}

/* ==========================================================================
   scroll reveals
   ========================================================================== */

/**
 * Reveals use IntersectionObserver rather than scroll-position triggers:
 * an observer reports the current state as soon as it observes an element, so
 * a restored scroll position, an in-page anchor or a jump all reveal correctly
 * instead of leaving content invisible below the fold.
 *
 * The movement itself is a CSS transition the observer switches on with
 * .is-in. It used to be a GSAP tween, and a tween only advances while the
 * animation ticker is being served. Throttle the page — a laptop on battery,
 * a browser's efficiency mode, a machine under load — and that ticker drops
 * to a few frames a second: measured at 3fps a section took twenty seconds
 * to arrive, and until it did there was nothing on the screen but
 * background, which is exactly what a visitor photographed. A transition
 * keeps its own clock, and where it cannot animate at all the end state
 * still lands. Nothing on this page may need JavaScript to become visible.
 */
export function initReveals(root = document) {
  const show = (els) => els.forEach((el) => {
    el.style.transform = 'none';
    el.style.opacity = '1';
  });

  if (prefersReducedMotion()) {
    show($$('.fade-up, .reveal > *', root));
    return;
  }

  /** The stagger is a transition-delay, set on whichever elements actually
      move. It is zeroed once it has been served, so a later change to the
      same properties is not held up behind a delay meant for the entrance. */
  const stagger = (els, step) => {
    els.forEach((el, n) => el.style.setProperty('--reveal-delay', `${Math.round(n * step)}ms`));
    // after the last one in the batch has finished moving, never during
    const done = 1300 + els.length * step;
    setTimeout(() => els.forEach((el) => el.style.setProperty('--reveal-delay', '0ms')), done);
  };

  /** Claimed up front: initMotion runs twice on a page (the page module, then
      boot), and neither pass may bind the same element again. */
  const claim = (els) => {
    els.forEach((el) => { el.dataset.revealBound = '1'; });
    return els;
  };

  // masked wipe for headings — the class goes on the box, which clips, and
  // each child carries its own place in the stagger
  const boxes = claim($$('.reveal', root).filter((b) => !b.dataset.revealBound && b.children.length));
  if (boxes.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        io.unobserve(entry.target);
        stagger([...entry.target.children], 70);
        entry.target.classList.add('is-in');
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.01 });
    boxes.forEach((b) => io.observe(b));
  }

  // staggered covers and blocks, across whatever came into view together
  const ups = claim($$('.fade-up', root).filter((el) => !el.dataset.revealBound));
  if (!ups.length) return;

  const io = new IntersectionObserver((entries) => {
    const hit = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    if (!hit.length) return;
    hit.forEach((el) => io.unobserve(el));
    stagger(hit, 55);
    hit.forEach((el) => el.classList.add('is-in'));
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.01 });

  ups.forEach((el) => io.observe(el));
}

/* ==========================================================================
   the hero: scrolling into the record
   ========================================================================== */

export function initHeroTransition() {
  const rig = $('#heroRig');
  if (!rig) return;

  if (prefersReducedMotion() || !hasGsap) return;

  const stage = $('.hero-stage', rig);
  const disc = $('.hero-disc', rig);
  const type = $('.hero-type', rig);
  const rail = $('.hero-rail', rig);
  const actions = $('.hero-actions', rig);
  // The deck was the one thing left standing while the record zoomed: the
  // address, the wordmark and the buttons had all gone and it sat there
  // alone in the corner. It leaves with them.
  const now = $('.now', rig);

  // --disc-x counts in vw, --disc-s is a ratio, --ap is a percentage; all three
  // are plain numbers so the scrub only ever interpolates numbers.
  // must match the CSS resting offset, or the disc jumps on load.
  // Pulled in from 22 when the record shrank: the old offset was sized for a
  // disc wider than the screen, where sliding it right only hid more of
  // something there was too much of anyway.
  const START_X = 13;

  // --disc-x and --disc-s are set on the stage, not the disc: the disc and
  // the veil both read them, and a custom property only travels downwards.
  // One source, so the hole cannot drift away from the record it is cut from.
  gsap.set(stage, { '--disc-x': START_X, '--disc-s': 1, '--ap': 0 });
  gsap.set(disc, { opacity: 1 });

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: rig,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.55,
      // No invalidateOnRefresh. Every value below is a plain constant, nothing
      // here depends on viewport size — but a refresh (an image finishing, the
      // fonts landing, a resize, a mobile URL bar) would make GSAP re-record
      // the tweens' start values from whatever state the disc happened to be
      // in. Refresh while scrolled to the end and the record's "start" became
      // scale 0, opacity 0 — scrolling back up then shrank it away to nothing.
    },
  });

  // 1 — the record slides to centre and grows: we move toward the label
  tl.to(stage, { '--disc-x': 0, '--disc-s': 2.7, duration: 0.5 }, 0)
    // 2 — the wordmark lifts out of frame
    // autoAlpha, not opacity: at 0 it also sets visibility:hidden, which is
    // what stops the faded hero copy from intercepting clicks on the crate
    // showing through the hole below it.
    .to(type, { yPercent: -36, autoAlpha: 0, duration: 0.4 }, 0)
    .to([rail, actions, now].filter(Boolean), { autoAlpha: 0, y: -24, duration: 0.3 }, 0)
    // 3 — keep pushing in until the centre label fills the frame
    // 4.4 when the record was min(126vh, 92vw). It is min(74vh, 53vw) now,
    // about .58 of that, so the same apparent size at the end of the push
    // needs 4.4 / .58 — otherwise the hole opens while the label is still a
    // long way from filling the frame.
    .to(stage, { '--disc-s': 7.6, duration: 0.26 }, 0.48)
    // 4 — the spindle hole opens through the stage onto the shop itself.
    // It ramps well past the radius that covers the screen (a square viewport,
    // the worst case, is clear at --ap 94) so the corners are gone by ~0.77
    // whatever the aspect ratio. Stopping the ramp near that radius meant a
    // near-square window still had the record biting into the crate's left
    // edge while the section had already scrolled into place.
    .to(stage, { '--ap': 9, duration: 0.12 }, 0.50)
    .to(stage, { '--ap': 190, duration: 0.26 }, 0.62)
    // the record fades out behind the fully open hole
    .to(disc, { opacity: 0, duration: 0.08 }, 0.74)
    // A timeline's duration is wherever its last child ends, and the scrub maps
    // the whole scroll across that duration. Ending at 0.88 therefore stretched
    // every position above by 1/0.88 — the hole finished at the very bottom of
    // the track instead of at 0.88, which is what kept the crate half-masked.
    // This empty beat pins the duration at 1 so a position IS a scroll
    // progress, and the numbers above mean what they say.
    .to({}, { duration: 0.001 }, 0.999);

}

/* ==========================================================================
   parallax: the catalogue strip drifts against vertical scroll
   ========================================================================== */

export function initParallax(root = document) {
  if (prefersReducedMotion() || !hasGsap) return;

  $$('[data-parallax]', root).forEach((el) => {
    if (el.dataset.parallaxBound) return;
    el.dataset.parallaxBound = '1';
    const amount = parseFloat(el.dataset.parallax) || 60;
    gsap.fromTo(el, { y: amount }, {
      y: -amount,
      ease: 'none',
      scrollTrigger: { trigger: el.closest('section') || el, start: 'top bottom', end: 'bottom top', scrub: true },
    });
  });

  $$('[data-drift]', root).forEach((el) => {
    if (el.dataset.driftBound) return;
    el.dataset.driftBound = '1';
    const amount = parseFloat(el.dataset.drift) || 120;
    gsap.fromTo(el, { x: amount }, {
      x: -amount,
      ease: 'none',
      scrollTrigger: { trigger: el.closest('section') || el, start: 'top bottom', end: 'bottom top', scrub: true },
    });
  });
}

/* ==========================================================================
   boot
   ========================================================================== */

/**
 * The record behind Odeljenja pulses forever. It is subtle, but it is a scale
 * and opacity loop on an element close to a thousand pixels across, and it ran
 * on while the section was nowhere near the screen.
 */
export function initGroovePause(root = document) {
  if (!('IntersectionObserver' in window)) return;
  const els = $$('.grooved', root).filter((el) => !el.dataset.pauseBound);
  if (!els.length) return;

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => e.target.classList.toggle('is-idle', !e.isIntersecting));
  }, { rootMargin: '200px' });

  els.forEach((el) => {
    el.dataset.pauseBound = '1';
    el.classList.add('is-idle');
    io.observe(el);
  });
}

export function initMotion(root = document) {
  initVinyl(root);
  initReveals(root);
  initParallax(root);
  initGroovePause(root);
  if (hasGsap) {
    // Fonts change metrics; recalculate once they land.
    document.fonts?.ready.then(() => ScrollTrigger.refresh());
  }
}

/** Release triggers created for a subtree (used when a grid is re-rendered). */
export function refreshMotion() {
  if (hasGsap) ScrollTrigger.refresh();
}

export { hasGsap };

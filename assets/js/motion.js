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
   side-scroll: a section the page scrolls through sideways
   ==========================================================================

   The section pins when its top reaches the top of the screen, and for as
   long as it is pinned the vertical scroll drives its track to the left, so
   the next record comes in from the right. When the last one is fully in,
   the pin lets go and the page carries on down.

   The pin is as long as the track has to travel — one pixel of scroll per
   pixel of travel — so the speed is the speed the visitor is already
   scrolling at and not a number picked here.

   Desktop only, and not under reduced motion. Below 861px the spreads are a
   single column already, and a phone has a perfectly good way of reading a
   column; there the section stays as it is. Everything that makes it a rail
   is behind the .is-rail class this adds, so without JavaScript, or with
   motion off, the section is the plain vertical stack. */
export function initSideScroll(root = document) {
  if (!hasGsap || typeof gsap.matchMedia !== 'function') return;

  $$('[data-side-scroll]', root).forEach((section) => {
    if (section.dataset.sideBound) return;
    const track = $('[data-side-track]', section);
    if (!track || track.children.length < 2) return;
    section.dataset.sideBound = '1';

    const mm = gsap.matchMedia();
    mm.add('(min-width: 861px) and (prefers-reduced-motion: no-preference)', () => {
      section.classList.add('is-rail');

      // How far the track has to travel for its last item to end where the
      // column's text ends. Read on every refresh, so a resize or a font
      // landing re-measures it rather than leaving a gap or a cut-off record.
      // The column's content width, not its clientWidth: clientWidth counts
      // the padding, and measuring against it stopped the last spread a
      // gutter past the edge.
      const travel = () => {
        const col = track.parentElement;
        const cs = getComputedStyle(col);
        const inner = col.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return Math.max(0, track.scrollWidth - inner);
      };

      gsap.to(track, {
        x: () => -travel(),
        ease: 'none',
        scrollTrigger: {
          trigger: section,
          start: 'top top',
          end: () => '+=' + travel(),
          pin: true,
          scrub: 0.6,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      });

      return () => {
        section.classList.remove('is-rail');
        gsap.set(track, { clearProps: 'transform' });
      };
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
  initSideScroll(root);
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

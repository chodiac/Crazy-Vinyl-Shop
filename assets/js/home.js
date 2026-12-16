/* ==========================================================================
   home.js - hydrates the product strips on the front page.

   Section structure and store details are rendered at build time; this fills
   in the parts that must follow the live catalogue.
   ========================================================================== */

import {
  loadProducts, newest, isOnSale, formatPrice, effectivePrice,
  taxonomyLine, buildFacets, formatName, loadImageManifest,
} from './store.js';
import { $, $$, esc, renderGrid, buildMarquee, artworkMarkup, mountArtwork, initRail } from './ui.js';
import { initMotion } from './motion.js';


const SELECTED_COUNT = 3;
const FEATURED_MAX = 8;   // marked "Istaknuto": up to this many slide past
// A rail carries more titles than the grid did without taking more page.
const NEW_COUNT = 14;

/**
 * Cycles the record on the deck through titles actually in stock.
 *
 * The first screen used to carry a tagline and nothing else, which is a lot
 * of empty counter for a shop with 1,682 records on it. This puts real ones
 * there, and gives the page something moving the moment it opens.
 *
 * It costs one timer. It stops when the tab is hidden and when the hero has
 * scrolled away, because a timer rewriting text behind a scrolled page is
 * work nobody asked for - and on a slow phone that is the kind of work that
 * shows.
 */
/**
 * The records the hero steps through - one list, used twice.
 *
 * The line under the wordmark and the rack of sleeves beside it have to be
 * showing the same record, and the only way to be sure of that is for them to
 * be reading the same array in the same order rather than each picking their
 * own favourites and hoping.
 *
 * Featured first because the shop said so, then newest, and records with a
 * sleeve ahead of records without - the rack is a picture, and a picture of
 * six blank cards is not one.
 */
/** The shop wall behind the hero: rows of sleeves from the same pool, each
    row twice over so it can drift half its width and start again unseen. */
function initWall(host, pool) {
  if (!host) return;
  const covers = pool.map((p) => p.cover).filter(Boolean);
  if (covers.length < 6) { host.remove(); return; }
  const rows = window.innerWidth < 860 ? 5 : 4;
  const per = Math.min(16, Math.max(8, Math.ceil(covers.length / rows)));
  let k = 0;
  for (let r = 0; r < rows; r++) {
    const row = document.createElement('div');
    row.className = 'hero-wall__row';
    row.style.setProperty('--wall-t', `${80 + r * 17}s`);
    const set = [];
    for (let j = 0; j < per; j++) set.push(covers[(k++ * 7) % covers.length]);
    for (const src of [...set, ...set]) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      row.append(img);
    }
    host.append(row);
  }
}

/** The wash of colour behind the line: the deck's record, blurred. Returns a
    setter; each call fades the new cover in over the last. */
function initGlow(host) {
  if (!host) return () => {};
  const [a, b] = host.children;
  let front = a;
  let last = '';
  return (src) => {
    if (!src || src === last) return;
    last = src;
    const back = front === a ? b : a;
    back.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`;
    back.classList.add('is-on');
    front.classList.remove('is-on');
    front = back;
  };
}

async function heroPool(products) {
  let manifest;
  try {
    manifest = await loadImageManifest();
  } catch {
    manifest = new Map();
  }
  const rank = (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0)
    || String(b.addedAt).localeCompare(String(a.addedAt));

  const withArt = [];
  const without = [];
  for (const p of products) {
    if (!p.available || !(p.artist || p.title)) continue;
    const cover = manifest.get(p.slug)?.url || '';
    (cover ? withArt : without).push({ ...p, cover });
  }
  withArt.sort(rank);
  without.sort(rank);

  /* Records without a sleeve do not belong in the hero. The rack is a picture
     of the shop's stock, and a picture of blank cardboard is not one - a
     visitor who lands on six of those has been shown nothing. They are still
     in the catalogue below, where a listing can say in words what a sleeve
     would have said in a glance.

     Unless there are not enough covers to fill the rack, in which case a short
     rack of real records beats an empty hero. */
  return withArt.length >= 8 ? withArt : [...withArt, ...without];
}

function initNowPlaying(pool, onChange) {
  const host = $('#nowPlaying');
  if (!host) return;

  const line = $('.now__line', host);
  const play = $('#nowPlay', host);
  if (!line || pool.length < 2) return;

  // Start somewhere different on each visit, so the shop does not always
  // open on the same record.
  let i = Math.floor(Math.random() * pool.length);
  let timer = null;
  let over = false;     // pointer on the records: wait
  let seen = true;      // hero on screen
  let resume = 0;       // after somebody steps, the deck waits, then goes on
  const RESUME_MS = 7000;

  const paint = (p) => {
    // formatName, not the raw field: that one still holds the whole pressing
    // description, and "LP, Album, Reissue, Remastered, 180g · 2020" is not a
    // line anybody reads off a deck.
    const bits = [formatName(p), p.year].filter(Boolean).join(' · ');
    line.innerHTML = `<span class="now__artist">${esc(p.artist || 'Crazy Vinyl Shop')}</span>`
      + `<span class="now__title">${esc(p.title || p.slug)}</span>`
      + (bits ? `<span class="now__meta">${esc(bits)}</span>` : '');
    // Play is the only control that goes anywhere, so it is the only one
    // whose destination has to keep step with what is on screen.
    if (play) play.href = p.href;
  };

  /** Move by n and fade through the swap. The class drives one opacity
      transition in CSS; nothing is animated from here. */
  const step = (n) => {
    i = (i + n + pool.length) % pool.length;
    // The rack is told straight away, not after the fade: the sleeves should
    // already be sliding while the text is still dissolving, the way a record
    // is out of the sleeve before you have finished reading the label.
    onChange?.(i, n);
    host.classList.add('is-turning');
    setTimeout(() => {
      paint(pool[i]);
      host.classList.remove('is-turning');
    }, 450);
  };

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = () => {
    if (calm || timer || over || !seen || document.hidden) return;
    timer = setInterval(() => step(1), 4200);
  };
  const stop = () => { clearInterval(timer); timer = null; };
  /** The visitor moved the records: stop under their hand, start again a
      little after they let go. */
  const pause = () => {
    stop();
    clearTimeout(resume);
    resume = setTimeout(start, RESUME_MS);
  };

  /* The way in from outside - the rack calls this when somebody clicks a
     sleeve. It goes through step() like the buttons do, so the text fade, the
     rack's slide and the Otvori ploču link all move together; a second path
     that set the index directly would be a second chance to get that wrong.

     Picking a record counts as taking the controls, same as the buttons: the
     deck stops flipping on its own once somebody has said what they want. */
  const goTo = (n) => {
    const target = ((n % pool.length) + pool.length) % pool.length;
    if (target === i) return;
    pause();
    step(target - i);
  };
  /* By a number of places, for the crate: a sleeve three to the left is
     three back, whatever its place in the pool. */
  const goBy = (d) => {
    if (!d) return;
    pause();
    step(d);
  };
  // Pointer over the line: the deck waits rather than sliding a record out
  // from under it. Off again, it carries on, unless the visitor took over.
  const hold = (on) => {
    over = on;
    if (on) stop();
    else { clearTimeout(resume); resume = setTimeout(start, 1200); }
  };
  const api = { goTo, goBy, hold };

  // Prev and next hand the deck over. Once they are touched the automatic
  // flip stops for good: a list that keeps moving while somebody is stepping
  // through it is a list that loses their place.
  for (const btn of $$('[data-now]', host)) {
    btn.addEventListener('click', () => {
      pause();
      step(btn.dataset.now === 'prev' ? -1 : 1);
    });
  }

  paint(pool[i]);
  onChange?.(i, 0);
  if (calm) return api;

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      seen ? start() : stop();
    }, { rootMargin: '0px' }).observe(host);
  } else {
    start();
  }

  return api;
}

/**
 * The line of sleeves in the hero.
 *
 * Keyed by a running position rather than by a place in the pool, so the
 * line can run on in either direction for as long as anybody presses next:
 * position v shows pool[v mod n], the one in the middle is V, and a step
 * moves V. Only the sleeves that can be on screen exist; the ones sliding off
 * one end are removed and new ones come in at the other, out of sight.
 */
function initCrate(root, pool, { onPick, onHover } = {}) {
  const stage = $('.crate__stage', root);
  const n = pool.length;
  if (!stage || !n) return null;

  let V = 0;
  const items = new Map();

  const metrics = () => {
    const c = stage.clientHeight || 300;
    const s = c * 0.8;
    // Negative: each sleeve tucks a little under the one nearer the middle,
    // the way records stand in a crate, so more of them fit across.
    const gap = c * -0.15;
    const peek = 0;
    const half = root.clientWidth / 2;
    const span = Math.ceil(Math.max(0, half - c / 2) / (s + gap)) + 2;
    return { c, s, gap, peek, span, half };
  };

  const xFor = (o, m) => {
    if (!o) return 0;
    const x = m.c / 2 + m.gap + (Math.abs(o) - 1) * (m.s + m.gap) + m.s / 2;
    return o > 0 ? x + m.peek : -x;
  };

  const make = (v) => {
    const p = pool[((v % n) + n) % n];
    const a = document.createElement('a');
    a.className = 'crate__item';
    a.href = p.href;
    a.tabIndex = -1;
    a.dataset.v = String(v);
    a.setAttribute('aria-hidden', 'true');
    a.innerHTML = '<span class="crate__sleeve">' + (p.cover
      ? `<img src="${esc(p.cover)}" alt="" decoding="async">`
      : `<span class="crate__blank"><b>${esc(p.artist || '')}</b><span>${esc(p.title || '')}</span></span>`)
      + '</span>';
    return a;
  };

  const layout = () => {
    const m = metrics();
    const want = new Set();
    for (let o = -m.span; o <= m.span; o++) want.add(V + o);
    for (const [v, el] of items) {
      if (!want.has(v)) { el.remove(); items.delete(v); }
    }
    for (const v of want) {
      const o = v - V;
      // An arc: each sleeve further out stands a little lower and leans
      // away from the middle, like the top of the record behind the name.
      const drop = m.c * (0.045 * o * o - 0.03 * Math.abs(o));
      const lean = o * 3.8;
      const t = `translateX(${xFor(o, m).toFixed(1)}px) translateY(${drop.toFixed(1)}px) `
        + `rotate(${lean}deg) scale(${o ? (m.s / m.c).toFixed(4) : 1})`;
      let el = items.get(v);
      if (!el) {
        el = make(v);
        // In place from the start: a new sleeve appears where it belongs,
        // out of sight at the end of the line, rather than sliding in from
        // the middle.
        // the picture too, or it fades from colour to grey as it arrives
        el.classList.add('is-new');
        el.style.transform = t;
        stage.appendChild(el);
        items.set(v, el);
        void el.offsetWidth;
        el.classList.remove('is-new');
      }
      el.style.transform = t;
      // The line dies away toward the edges of the window, judged by the
      // sleeve's inner edge: solid near the middle, gone as it leaves.
      const near = o ? Math.max(0, Math.abs(xFor(o, m)) - m.s / 2) / m.half : 0;
      el.style.opacity = String(Math.max(0, Math.min(1, (1 - near) / 0.55)).toFixed(3));
      el.style.zIndex = String(o ? 98 - Math.abs(o) : 100);
      el.classList.toggle('is-current', !o);
    }
  };

  let turnTimer = 0;
  const move = (d) => {
    V += d;
    root.classList.add('is-turning');
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => root.classList.remove('is-turning'), 520);
    layout();
  };
  const set = (i) => { V = i; layout(); };

  stage.addEventListener('click', (ev) => {
    const el = ev.target.closest('.crate__item');
    if (!el) return;
    const d = Number(el.dataset.v) - V;
    // The middle one goes to its page like any link; the others come to the
    // middle first.
    if (d) {
      ev.preventDefault();
      onPick?.(d);
    }
  });
  /* Grab and pull: the whole line follows the hand, and on letting go it
     settles on the sleeve nearest the middle. A pull of a few pixels is
     still a click. */
  let drag = null;
  let dragged = false;
  const pitch = () => { const m = metrics(); return m.s + m.gap; };
  stage.addEventListener('dragstart', (ev) => ev.preventDefault());
  stage.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    drag = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, dx: 0, live: false };
    dragged = false;
  });
  stage.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x;
    if (!drag.live) {
      // sideways first; up and down is left to the page's own scroll
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(ev.clientY - drag.y)) return;
      drag.live = true;
      dragged = true;
      stage.setPointerCapture(ev.pointerId);
      root.classList.add('is-dragging');
      onHover?.(true);
    }
    drag.dx = dx;
    stage.style.translate = `${dx.toFixed(1)}px 0`;
  });
  const drop = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const { dx, live } = drag;
    drag = null;
    if (!live) return;
    root.classList.remove('is-dragging');
    const d = -Math.round(dx / pitch());
    stage.style.translate = '';
    if (d) onPick?.(d);
    if (ev.pointerType !== 'mouse') onHover?.(false);
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
  // A click that ends a pull is not a click on a sleeve.
  stage.addEventListener('click', (ev) => {
    if (dragged) { ev.preventDefault(); ev.stopImmediatePropagation(); dragged = false; }
  }, true);
  // Two-finger sideways swipe on a trackpad: one sleeve per gesture.
  let wheelAt = 0;
  root.addEventListener('wheel', (ev) => {
    if (Math.abs(ev.deltaX) <= Math.abs(ev.deltaY) || Math.abs(ev.deltaX) < 12) return;
    ev.preventDefault();
    const now = performance.now();
    if (now - wheelAt < 450) return;
    wheelAt = now;
    onPick?.(ev.deltaX > 0 ? 1 : -1);
  }, { passive: false });

  root.addEventListener('pointerenter', (ev) => { if (ev.pointerType === 'mouse') onHover?.(true); });
  root.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') onHover?.(false); });
  // The middle sleeve is as big as the row lets it be: the height left once
  // the address, heading, deck and buttons have theirs, capped by the width
  // so three sleeves still show across. A tall screen gets bigger records,
  // not a gap.
  const fit = () => {
    const W = window.innerWidth;
    const narrow = W < 860;
    const cmin = narrow ? Math.min(W * 0.58, 300) : 220;
    const cmax = narrow ? Math.min(W * 0.64, 380) : Math.min(W * 0.48, 640);
    root.style.setProperty('--cmin', `${cmin.toFixed(0)}px`);
    const c = Math.max(cmin, Math.min(cmax, root.clientHeight / 1.1));
    root.style.setProperty('--c', `${c.toFixed(1)}px`);
  };
  fit();
  new ResizeObserver(() => { fit(); layout(); }).observe(root);

  return { move, set };
}

/* Poseti nas and the footer share the last screen: the section is told the
   footer's height and fills the rest (see .section.visit-home). */
function fitLastScreen() {
  const sec = document.getElementById('radnja');
  const foot = document.querySelector('.footer');
  if (!sec || !foot) return;
  const set = () => sec.style.setProperty('--foot-h', `${foot.offsetHeight}px`);
  set();
  new ResizeObserver(set).observe(foot);
}

/** The hero heading, word by word: each word rises in on load, then a light
    runs along the line now and then. Text stays the CMS's; only wrapped. */
function initLede() {
  const h = document.querySelector('.hero-lede');
  if (!h || h.dataset.split) return;
  h.dataset.split = '1';
  const words = h.textContent.trim().split(/\s+/);
  h.setAttribute('aria-label', h.textContent.trim());
  h.innerHTML = words.map((w, i) => `<span class="lede-w" aria-hidden="true" style="--i:${i}">${esc(w)}</span>`).join(' ');
  h.style.setProperty('--n', String(words.length));
}

/** The picks' sleeve is as tall as Sa gramofona has room for once its head
    is placed: measured, so no screen size leaves it short or spilling. */
function fitPicks() {
  const frame = document.querySelector('.home-frame');
  const g = document.getElementById('gramofon');
  if (!frame || !g) return;
  const set = () => {
    if (!frame.classList.contains('is-rail')) { frame.style.removeProperty('--cover'); return; }
    const cs = getComputedStyle(g);
    const head = g.querySelector('.sec-head');
    const hs = head ? getComputedStyle(head) : null;
    const used = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
      + (head ? head.offsetHeight + parseFloat(hs.marginBottom) : 0) + 8;
    const c = Math.max(170, Math.min(480, g.clientHeight - used));
    frame.style.setProperty('--cover', `${Math.round(c)}px`);
  };
  new ResizeObserver(set).observe(g);
  new MutationObserver(set).observe(frame, { attributes: true, attributeFilter: ['class'] });
  set();
}

export async function initHome() {
  initLede();
  fitPicks();
  fitLastScreen();

  // The label - logo included - is a child of .vinyl__spin, so the rotation
  // engine already turns it with the record at scroll velocity. Do not add a
  // second tween here; it would spin the logo out of step with the disc.

  const products = await loadProducts();

  /* ---- the hero: one list, a line of text and a rack of sleeves ---- */
  const pool = await heroPool(products);
  let deck = null;
  if (pool.length) {
    const crateEl = $('#crate');
    // Late-bound: the crate exists before the deck and the deck drives it.
    // Two views of one index, and this is the wire between them.
    const crate = crateEl ? initCrate(crateEl, pool, {
      onPick: (d) => deck?.goBy(d),
      onHover: (on) => deck?.hold(on),
    }) : null;
    const glow = initGlow($('#heroGlow'));
    initWall($('#heroWall'), pool);
    deck = initNowPlaying(pool, (i, d) => {
      (d ? crate?.move(d) : crate?.set(i));
      glow(pool[i]?.cover);
    });
    if (!deck) crate?.set(0);
  }

  /* ---- novo u ponudi: real newest titles ---- */
  const newIn = $('#newIn');
  if (newIn) {
    const picks = newest(products, NEW_COUNT);
    renderGrid(newIn, picks);
    // after the cards exist, or there is nothing to measure a page against
    initRail($('#newInRail'));
  }

  /* ---- genre marquee: real genres, most stocked first ---- */
  const marquee = $('#genreMarquee');
  if (marquee) {
    const facets = buildFacets(products);
    const genres = [...facets.genre.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([g]) => g.toUpperCase());
    const extra = [];
    if (facets.origin.has('exYu')) extra.push('EX-YU');
    buildMarquee(marquee, [...genres, ...extra]);
  }

  /* ---- selected records: editorial spreads ---- */
  const selected = $('#selected');
  if (selected) {
    const pool = newest(products.filter((p) => p.available));
    const picks = [];
    // A title marked as featured in the admin goes first: that is the whole
    // point of the flag. Everything below is the fallback for when nothing
    // has been marked, which is how this section behaved before.
    for (const p of pool) {
      if (picks.length >= FEATURED_MAX) break;
      if (p.featured) picks.push(p);
    }
    // Sa gramofona is the shop's own picks: once anything is marked
    // "Istaknuto" in the admin, only those are shown. The rest below is the
    // fallback for when nothing is marked yet.
    // then prefer titles that actually carry liner notes / a tracklist
    if (!picks.length) for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (picks.includes(p)) continue;
      if (p.hasNotes || p.trackCount > 0) picks.push(p);
    }
    if (!pool.some((p) => p.featured)) for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (!picks.includes(p)) picks.push(p);
    }

    selected.innerHTML = picks.map((p, i) => {
      const sale = isOnSale(p);
      const tax = taxonomyLine(p);
      return `
        <article class="selected__item fade-up">
          <a class="selected__art" href="${esc(p.href)}"
             aria-label="${esc([p.artist, p.title].filter(Boolean).join(' - ') || p.slug)}">
            <div class="selected__disc vinyl" aria-hidden="true">
              <div class="vinyl__spin" data-spin data-speed="${(0.5 + i * 0.25).toFixed(2)}">
                <div class="vinyl__label"><span class="vinyl__labeltype">${esc((p.artist || 'CVS').slice(0, 3).toUpperCase())}</span></div>
              </div>
              <span class="vinyl__hole"></span>
            </div>
            ${artworkMarkup(p, { tag: `IZBOR / ${String(i + 1).padStart(2, '0')}` })}
          </a>
          <div class="selected__body">
            <p class="selected__n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</p>
            ${p.artist ? `<h3 class="selected__artist"><a href="${esc(p.href)}">${esc(p.artist)}</a></h3>` : ''}
            <p class="selected__title"><a href="${esc(p.href)}">${esc(p.title || p.slug)}</a></p>
            ${tax ? `<p class="selected__tax">${tax.split(' · ').map((t) => `<span>${esc(t)}</span>`).join('')}${p.country ? `<span>${esc(p.country)}</span>` : ''}</p>` : ''}
            <div class="selected__row">
              <span class="sticker">${formatPrice(effectivePrice(p))}</span>
              ${sale ? `<s class="text-dim">${formatPrice(p.price)}</s>` : ''}
            </div>
            <div class="selected__row" style="margin-top:1.25rem">
              <button type="button" class="btn" data-add="${esc(p.slug)}">Dodaj u korpu</button>
              <a class="btn btn--ghost" href="${esc(p.href)}">Detalji izdanja</a>
            </div>
          </div>
        </article>`;
    }).join('');
    mountArtwork(selected);
  }

  /* ---- live catalogue tallies in the hero rail ---- */
  const tally = $('#heroTally');
  if (tally) {
    const avail = products.filter((p) => p.available).length;
    tally.innerHTML = `<b>${products.length}</b> naslova &nbsp;/&nbsp; <b>${avail}</b> na stanju`;
  }

  initMotion(document);
}

/* ==========================================================================
   home.js — hydrates the product strips on the front page.

   Section structure and store details are rendered at build time; this fills
   in the parts that must follow the live catalogue.
   ========================================================================== */

import {
  loadProducts, newest, isOnSale, formatPrice, effectivePrice,
  taxonomyLine, buildFacets, formatName, loadImageManifest,
} from './store.js';
import { $, $$, esc, renderGrid, buildMarquee, artworkMarkup, mountArtwork, initRail } from './ui.js';
import { initMotion } from './motion.js';
import { url } from './paths.js';

/* Modules are versioned through the import map; a dynamic import has to
   carry the same query or it reaches for an unversioned twin. */
const VER = new URL(import.meta.url).search;

const SELECTED_COUNT = 6;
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
 * work nobody asked for — and on a slow phone that is the kind of work that
 * shows.
 */
/**
 * The records the hero steps through — one list, used twice.
 *
 * The line under the wordmark and the rack of sleeves beside it have to be
 * showing the same record, and the only way to be sure of that is for them to
 * be reading the same array in the same order rather than each picking their
 * own favourites and hoping.
 *
 * Featured first because the shop said so, then newest, and records with a
 * sleeve ahead of records without — the rack is a picture, and a picture of
 * six blank cards is not one.
 */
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
     of the shop's stock, and a picture of blank cardboard is not one — a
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
  let held = false;   // the visitor took the controls; stop flipping under them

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
    onChange?.(i);
    host.classList.add('is-turning');
    setTimeout(() => {
      paint(pool[i]);
      host.classList.remove('is-turning');
    }, 450);
  };

  const start = () => { if (!timer && !held) timer = setInterval(() => step(1), 4200); };
  const stop = () => { clearInterval(timer); timer = null; };

  /* The way in from outside — the rack calls this when somebody clicks a
     sleeve. It goes through step() like the buttons do, so the text fade, the
     rack's slide and the Otvori ploču link all move together; a second path
     that set the index directly would be a second chance to get that wrong.

     Picking a record counts as taking the controls, same as the buttons: the
     deck stops flipping on its own once somebody has said what they want. */
  const goTo = (n) => {
    const target = ((n % pool.length) + pool.length) % pool.length;
    if (target === i) return;
    held = true;
    stop();
    step(target - i);
  };
  const api = { goTo };

  // Prev and next hand the deck over. Once they are touched the automatic
  // flip stops for good: a list that keeps moving while somebody is stepping
  // through it is a list that loses their place.
  for (const btn of $$('[data-now]', host)) {
    btn.addEventListener('click', () => {
      held = true;
      stop();
      step(btn.dataset.now === 'prev' ? -1 : 1);
    });
  }

  paint(pool[i]);
  onChange?.(i);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return api;

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop()),
      { rootMargin: '0px' }).observe(host);
  } else {
    start();
  }

  return api;
}

export async function initHome() {
  // The label — logo included — is a child of .vinyl__spin, so the rotation
  // engine already turns it with the record at scroll velocity. Do not add a
  // second tween here; it would spin the logo out of step with the disc.

  const products = await loadProducts();

  /* ---- the hero: one list, a line of text and a rack of sleeves ---- */
  const pool = await heroPool(products);
  let moveRack = null;
  let deck = null;
  if (pool.length) {
    const rack = $('#heroRack');
    if (rack) {
      const { initRack } = await import(`./rack.js${VER}`);
      // Late-bound on purpose: the rack is built before the deck exists, and
      // the deck needs the rack. Neither owns the other — they are two views
      // of one index, and this is the wire between them.
      moveRack = await initRack(rack, pool, { onPick: (i) => deck?.goTo(i) });
    }
    deck = initNowPlaying(pool, (i) => moveRack?.(i));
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

  /* ---- sa gramofona: a band of sleeves ---- */
  const selected = $('#selected');
  if (selected) {
    const pool = newest(products.filter((p) => p.available));
    const picks = [];
    // A title marked as featured in the admin goes first: that is the whole
    // point of the flag. The rest fills the band out with the newest stock.
    for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (p.featured) picks.push(p);
    }
    for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (!picks.includes(p)) picks.push(p);
    }

    // No caption under the sleeves. On a record the cover is the name — and a
    // row of six captions is the row of text this band replaced. The name is
    // still on the link for anybody not reading by eye.
    selected.innerHTML = picks.map((p) => {
      const name = [p.artist, p.title].filter(Boolean).join(' – ') || p.slug;
      return `<a class="strip__item fade-up" href="${esc(p.href)}"
          title="${esc(name)}" aria-label="${esc(name)}">
        ${artworkMarkup(p)}
      </a>`;
    }).join('');
    mountArtwork(selected);
  }

  /* ---- sale band: only ever shows what the catalogue marks as on sale ---- */
  const saleBand = $('#saleBand');
  if (saleBand) {
    const onSale = products.filter(isOnSale);
    const count = onSale.length;
    $('#saleCount')?.replaceChildren(document.createTextNode(String(count)));
    if (count) {
      renderGrid(saleBand, newest(onSale, 4));
    } else {
      saleBand.innerHTML = `
        <p class="sale-none">
          <span class="text-dim">Trenutno nema aktivne rasprodaje.</span>
          <a class="link-cat" href="${esc(url('ploce/'))}">Pogledaj ploče</a>
        </p>`;
    }
  }

  /* ---- live catalogue tallies in the hero rail ---- */
  const tally = $('#heroTally');
  if (tally) {
    const avail = products.filter((p) => p.available).length;
    tally.innerHTML = `<b>${products.length}</b> naslova &nbsp;/&nbsp; <b>${avail}</b> na stanju`;
  }

  initMotion(document);
}

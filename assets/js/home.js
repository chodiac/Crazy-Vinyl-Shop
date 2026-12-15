/* ==========================================================================
   home.js — hydrates the product strips on the front page.

   Section structure and store details are rendered at build time; this fills
   in the parts that must follow the live catalogue.
   ========================================================================== */

import {
  loadProducts, newest, isOnSale, formatPrice, effectivePrice,
  taxonomyLine, buildFacets, formatName,
} from './store.js';
import { $, $$, esc, renderGrid, buildMarquee, artworkMarkup, vinylMarkup, mountArtwork, initRail } from './ui.js';
import { initMotion, initHeroTransition } from './motion.js';
import { url } from './paths.js';

const SELECTED_COUNT = 3;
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
function initNowPlaying(products) {
  const host = $('#nowPlaying');
  if (!host) return;

  const line = $('.now__line', host);
  const play = $('#nowPlay', host);
  const pool = products.filter((p) => p.available && (p.artist || p.title));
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
    host.classList.add('is-turning');
    setTimeout(() => {
      paint(pool[i]);
      host.classList.remove('is-turning');
    }, 450);
  };

  const start = () => { if (!timer && !held) timer = setInterval(() => step(1), 4200); };
  const stop = () => { clearInterval(timer); timer = null; };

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
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop()),
      { rootMargin: '0px' }).observe(host);
  } else {
    start();
  }
}

const VER = new URL(import.meta.url).search;

export async function initHome() {
  initHeroTransition();

  // The label — logo included — is a child of .vinyl__spin, so the rotation
  // engine already turns it with the record at scroll velocity. Do not add a
  // second tween here; it would spin the logo out of step with the disc.

  const products = await loadProducts();
  initNowPlaying(products);

  /* ---- the fan ----
     It replaced the new-arrivals rail and the selected-records spreads. Both
     read the catalogue here and drew flat cards; the fan reads it itself,
     because it needs covers and stock as well as titles. */
  const fan = $('#fan');
  if (fan) {
    const { initFan } = await import(`./fan.js${VER}`);
    await initFan(fan);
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
      if (picks.length >= SELECTED_COUNT) break;
      if (p.featured) picks.push(p);
    }
    // then prefer titles that actually carry liner notes / a tracklist
    for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (picks.includes(p)) continue;
      if (p.hasNotes || p.trackCount > 0) picks.push(p);
    }
    for (const p of pool) {
      if (picks.length >= SELECTED_COUNT) break;
      if (!picks.includes(p)) picks.push(p);
    }

    selected.innerHTML = picks.map((p, i) => {
      const sale = isOnSale(p);
      const tax = taxonomyLine(p);
      return `
        <article class="selected__item fade-up">
          <a class="selected__art" href="${esc(p.href)}"
             aria-label="${esc([p.artist, p.title].filter(Boolean).join(' — ') || p.slug)}">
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
              <a class="btn" href="${esc(p.href)}">Detalji izdanja</a>
              <button type="button" class="btn btn--ghost" data-add="${esc(p.slug)}">Dodaj u korpu</button>
            </div>
          </div>
        </article>`;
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
        <div class="empty" style="grid-column:1/-1">
          <div class="empty__disc">${vinylMarkup({ label: 'SALE', spin: false })}</div>
          <p class="t-display">Trenutno nema aktivne rasprodaje</p>
          <p class="text-dim" style="max-width:46ch">Kada neki naslovi odu na sniženje, pojaviće se ovde i na stranici Rasprodaja.</p>
          <a class="btn btn--ghost" href="${esc(url('ploce/'))}">Pogledaj ploče</a>
        </div>`;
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

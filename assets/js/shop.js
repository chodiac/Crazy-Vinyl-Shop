/* ==========================================================================
   shop.js - the catalogue: search, facets, sorting, paging, URL state.

   Every filter value is derived from the product data. Values with no matches
   in the current result set are disabled rather than silently dropped, so the
   shape of the catalogue stays visible.
   ========================================================================== */

import {
  loadProducts, buildFacets, applyFilters, sortProducts, priceBounds,
  FACET_KEYS, FACET_LABELS, facetValueLabel, SORTS, formatNumber, isOnSale,
  facetValues,
} from './store.js';
import { $, $$, esc, renderGrid, createOverlay, toast } from './ui.js';
import { initMotion, refreshMotion } from './motion.js';

const PAGE = 48;

/** Facet key → query-string name. `availability` reads better as `status`. */
const PARAM = {
  category: 'cat', genre: 'genre', format: 'format', edition: 'izdanje', year: 'year',
  country: 'country', condition: 'condition', origin: 'origin', availability: 'status',
};

/* Which groups start open - the ones people actually reach for. */
const OPEN_BY_DEFAULT = new Set(['availability', 'genre', 'format']);

/* Over this many options a group scrolls inside itself instead of growing.
   Žanr alone has 157 values: left to grow it pushed Izdanje, Godina, Zemlja
   and Cena a few thousand pixels down the sidebar, so nobody knew they were
   there. Eight is the number that makes the whole column fit a 900px screen
   once Žanr and Format - the two that open by default - are both capped. */
const SCROLL_AFTER = 8;

export async function initShop() {
  const root = $('#shop');
  if (!root) return;

  const grid = $('#grid');
  const chipsHost = $('#activeFilters');
  const countHost = $('#resultCount');
  const sortSelect = $('#sortSelect');
  const searchInput = $('#shopSearch');
  const loadMoreHost = $('#loadMore');
  const filterHosts = $$('[data-filters-host]');

  const fixedCategory = root.dataset.fixedCategory || '';
  const saleOnly = root.dataset.saleOnly === 'true';

  const all = await loadProducts();
  const scope = saleOnly
    ? all.filter(isOnSale)
    : (fixedCategory ? all.filter((p) => p.category === fixedCategory) : all);

  // A category (or the sale) with nothing in it isn't a filtering problem.
  // Stand down the whole catalogue UI and leave the designed empty state that
  // the page was built with.
  if (!scope.length) {
    root.querySelector('.filters')?.remove();
    root.querySelector('.toolbar')?.remove();
    root.querySelector('.shop__side')?.remove();
    $('#filterSheet')?.remove();
    if (grid) grid.remove();
    if (loadMoreHost) loadMoreHost.remove();
    if (chipsHost) chipsHost.remove();
    root.style.display = 'block';
    return;
  }

  const bounds = priceBounds(scope);
  const scopeFacets = buildFacets(scope);

  /* ---------------- state ---------------- */

  const state = {
    q: '',
    sort: 'newest',
    min: 0,
    max: 0,
    shown: PAGE,
  };
  FACET_KEYS.forEach((k) => { state[k] = new Set(); });

  function readURL() {
    const sp = new URLSearchParams(location.search);
    state.q = sp.get('q') || '';
    const sort = sp.get('sort');
    state.sort = SORTS.some((s) => s.value === sort) ? sort : 'newest';
    state.min = Number(sp.get('min')) || 0;
    state.max = Number(sp.get('max')) || 0;
    FACET_KEYS.forEach((key) => {
      const raw = sp.get(PARAM[key]);
      state[key] = new Set(raw ? raw.split(',').map((v) => v.trim()).filter(Boolean) : []);
    });
    if (fixedCategory) state.category = new Set();
    state.shown = PAGE;
  }

  function writeURL(replace = false) {
    const sp = new URLSearchParams();
    if (state.q) sp.set('q', state.q);
    if (state.sort !== 'newest') sp.set('sort', state.sort);
    if (state.min) sp.set('min', String(state.min));
    if (state.max) sp.set('max', String(state.max));
    FACET_KEYS.forEach((key) => {
      if (fixedCategory && key === 'category') return;
      const set = state[key];
      if (set.size) sp.set(PARAM[key], [...set].join(','));
    });
    const qs = sp.toString();
    const url = `${location.pathname}${qs ? `?${qs}` : ''}`;
    if (replace) history.replaceState(null, '', url);
    else history.pushState(null, '', url);
  }

  const activeGroups = () => FACET_KEYS.filter((k) => state[k].size);

  /* ---------------- rendering ---------------- */

  function currentResults() {
    return sortProducts(applyFilters(scope, state), state.sort);
  }

  /**
   * Counts for a group are computed with that group's own filter removed, so a
   * multi-select inside one group still shows what each option would add.
   */
  function countsFor(key, results) {
    const probe = { ...state, [key]: new Set() };
    const base = applyFilters(scope, probe);
    const map = new Map();
    for (const p of base) {
      if (key === 'availability') {
        if (p.available) map.set('available', (map.get('available') || 0) + 1);
        else map.set('sold', (map.get('sold') || 0) + 1);
        if (isOnSale(p)) map.set('sale', (map.get('sale') || 0) + 1);
      } else {
        // facetValues, not p[key]: genre and format each hold a list, and a
        // count read off the raw string would not match the options shown.
        for (const v of facetValues(p, key)) map.set(v, (map.get(v) || 0) + 1);
      }
    }
    return map;
  }

  function sortValues(key, values) {
    if (key === 'year') return values.sort((a, b) => Number(b) - Number(a));
    if (key === 'availability') {
      const order = ['available', 'sold', 'sale'];
      return values.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    // Genre and edition are long and flat - 157 genres across 220 records,
    // most of them on a single title. Alphabetical put Acid Rock and Acoustic
    // at the top of an open group and buried Heavy Metal, which is what the
    // shop is mostly made of. Commonest first; alphabetical settles ties, so
    // the order is still stable. Country and the rest stay alphabetical:
    // there you are looking for one you already have in mind.
    if (key === 'genre' || key === 'edition') {
      const n = scopeFacets[key];
      return values.sort((a, b) => (n.get(b) || 0) - (n.get(a) || 0)
        || a.localeCompare(b, 'sr-RS'));
    }
    return values.sort((a, b) => a.localeCompare(b, 'sr-RS'));
  }

  function renderFilters(results) {
    const groups = FACET_KEYS
      .filter((key) => !(fixedCategory && key === 'category'))
      // Two values at least. A group with one can never narrow anything -
      // every record already has it - so it was 48px of sidebar spent on a
      // checkbox that does nothing (Stanje, with 'Novo' on all 220).
      .filter((key) => scopeFacets[key] && scopeFacets[key].size > 1)
      .map((key) => {
        const live = countsFor(key, results);
        const values = sortValues(key, [...scopeFacets[key].keys()]);
        const selected = state[key];
        const open = OPEN_BY_DEFAULT.has(key) || selected.size > 0;

        const opts = values.map((v) => {
          const n = live.get(v) || 0;
          const checked = selected.has(v);
          const empty = n === 0 && !checked;
          return `
            <label class="opt${empty ? ' is-empty' : ''}">
              <input type="checkbox" data-facet="${esc(key)}" value="${esc(v)}"${checked ? ' checked' : ''}${empty ? ' disabled' : ''}>
              <span class="opt__box" aria-hidden="true"></span>
              <span class="opt__label">${esc(facetValueLabel(key, v))}</span>
              <span class="opt__n">${n}</span>
            </label>`;
        }).join('');

        return `
          <div class="filters__group" data-collapsed="${open ? 'false' : 'true'}">
            <button type="button" class="filters__legend" data-toggle-group aria-expanded="${open}">
              <span>${esc(FACET_LABELS[key])}${selected.size ? ` (${selected.size})` : ''}</span>
              <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>
            </button>
            <div class="filters__opts${values.length > SCROLL_AFTER ? ' filters__opts--scroll' : ''}">${opts}</div>
          </div>`;
      });

    const priceGroup = bounds.max > bounds.min ? `
      <div class="filters__group" data-collapsed="${state.min || state.max ? 'false' : 'true'}">
        <button type="button" class="filters__legend" data-toggle-group aria-expanded="${state.min || state.max ? 'true' : 'false'}">
          <span>Cena (RSD)</span>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>
        </button>
        <div class="filters__opts">
          <div class="range">
            <div class="range__row">
              <label class="sr-only" for="priceMin">Najniža cena</label>
              <input class="range__input" id="priceMin" type="number" inputmode="numeric" min="${bounds.min}" max="${bounds.max}"
                     placeholder="${bounds.min}" value="${state.min || ''}" data-price="min">
              <span class="range__sep">–</span>
              <label class="sr-only" for="priceMax">Najviša cena</label>
              <input class="range__input" id="priceMax" type="number" inputmode="numeric" min="${bounds.min}" max="${bounds.max}"
                     placeholder="${bounds.max}" value="${state.max || ''}" data-price="max">
            </div>
            <button type="button" class="btn btn--ghost" data-price-apply>Primeni</button>
          </div>
        </div>
      </div>` : '';

    const html = groups.join('') + priceGroup;
    filterHosts.forEach((host) => {
      // Keep the two copies (sidebar + mobile sheet) identical.
      host.innerHTML = html;
      // A ticked option can sit a hundred rows down inside a scrolled group,
      // and the group then looks untouched. The count in the legend and the
      // chips above say otherwise, but the box itself should show it.
      host.querySelectorAll('.filters__opts--scroll').forEach((box) => {
        const row = box.querySelector('input:checked')?.closest('.opt');
        // Measured, not offsetTop: the box is not a positioned ancestor, so
        // offsetTop would be read against something further up the page.
        if (row) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
      });
    });
  }

  function renderChips() {
    if (!chipsHost) return;
    const chips = [];
    for (const key of activeGroups()) {
      for (const v of state[key]) {
        chips.push(`
          <button type="button" class="chip" data-remove-facet="${esc(key)}" data-value="${esc(v)}">
            ${esc(facetValueLabel(key, v))}
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg>
          </button>`);
      }
    }
    if (state.min || state.max) {
      const lo = state.min ? formatNumber(state.min) : formatNumber(bounds.min);
      const hi = state.max ? formatNumber(state.max) : formatNumber(bounds.max);
      chips.push(`
        <button type="button" class="chip" data-remove-price>
          ${lo}–${hi} RSD
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg>
        </button>`);
    }
    if (state.q) {
      chips.push(`
        <button type="button" class="chip" data-remove-q>
          „${esc(state.q)}“
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg>
        </button>`);
    }
    if (chips.length) {
      chips.push('<button type="button" class="chip chip--clear" data-clear-all>Obriši filtere</button>');
    }
    chipsHost.innerHTML = chips.join('');
    chipsHost.hidden = chips.length === 0;
  }

  /** The tally and the button under the grid, updated in place wherever they
      can be. Rewriting the button's host replaces the button, and a replaced
      button is one the keyboard has lost - which is why the old code had to
      hunt it down and focus it again, and why the page jumped. */
  function renderTallies(results, shownCount) {
    if (countHost) {
      countHost.innerHTML = results.length
        ? `Prikazano <strong>${formatNumber(shownCount)}</strong> od <strong>${formatNumber(results.length)}</strong>`
        : 'Nema rezultata';
    }

    if (!loadMoreHost) return;
    const remaining = results.length - shownCount;
    if (remaining <= 0) { loadMoreHost.innerHTML = ''; return; }

    const label = `Prikaži još ${formatNumber(Math.min(PAGE, remaining))}`;
    const rest = `Još ${formatNumber(remaining)} u ovoj selekciji`;
    const btn = loadMoreHost.querySelector('[data-load-more]');
    if (btn) {
      btn.textContent = label;
      const note = loadMoreHost.querySelector('[data-load-rest]');
      if (note) note.textContent = rest;
      return;
    }
    loadMoreHost.innerHTML = `
      <button type="button" class="btn btn--ghost" data-load-more>${label}</button>
      <p class="t-meta text-dim" data-load-rest>${rest}</p>`;
  }

  function renderResults(results) {
    const slice = results.slice(0, state.shown);

    if (!results.length) {
      grid.innerHTML = '';
      grid.insertAdjacentHTML('afterbegin', `
        <div class="empty" style="grid-column:1/-1">
          <p class="t-display">Nema rezultata</p>
          <p class="text-dim" style="max-width:44ch">Nijedan naslov ne odgovara izabranim filterima. Uklonite neki filter ili pretražite drugog izvođača.</p>
          <button type="button" class="btn" data-clear-all>Obriši filtere</button>
        </div>`);
    } else {
      renderGrid(grid, slice, { numbered: false });
    }

    renderTallies(results, slice.length);

    refreshMotion();
    initMotion(grid);
  }

  /** One page more, added to the bottom. Nothing already on the screen is
      touched: the cards stay, their covers stay loaded, the button stays the
      same element under the same finger, and the page does not move. */
  function appendResults(results, from) {
    const slice = results.slice(from, state.shown);
    if (slice.length) renderGrid(grid, slice, { numbered: false, append: true, indexFrom: from });

    renderTallies(results, Math.min(state.shown, results.length));

    refreshMotion();
    initMotion(grid);
  }

  function render({ pushUrl = true, replaceUrl = false } = {}) {
    const results = currentResults();
    renderFilters(results);
    renderChips();
    renderResults(results);
    if (searchInput && searchInput.value !== state.q) searchInput.value = state.q;
    if (sortSelect && sortSelect.value !== state.sort) sortSelect.value = state.sort;
    if (pushUrl) writeURL(replaceUrl);
  }

  /* ---------------- events ---------------- */

  document.addEventListener('change', (e) => {
    const box = e.target.closest('[data-facet]');
    if (!box) return;
    const { facet } = box.dataset;
    const set = state[facet];
    if (box.checked) set.add(box.value); else set.delete(box.value);
    state.shown = PAGE;
    render();
  });

  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle-group]');
    if (toggle) {
      const group = toggle.closest('.filters__group');
      const collapsed = group.dataset.collapsed === 'true';
      group.dataset.collapsed = String(!collapsed);
      toggle.setAttribute('aria-expanded', String(collapsed));
      return;
    }

    const rmFacet = e.target.closest('[data-remove-facet]');
    if (rmFacet) {
      state[rmFacet.dataset.removeFacet].delete(rmFacet.dataset.value);
      state.shown = PAGE;
      render();
      return;
    }

    if (e.target.closest('[data-remove-price]')) {
      state.min = 0; state.max = 0; state.shown = PAGE; render(); return;
    }

    if (e.target.closest('[data-remove-q]')) {
      state.q = ''; state.shown = PAGE; render(); return;
    }

    if (e.target.closest('[data-clear-all]')) {
      FACET_KEYS.forEach((k) => state[k].clear());
      state.q = ''; state.min = 0; state.max = 0; state.shown = PAGE;
      render();
      toast('Filteri obrisani');
      return;
    }

    if (e.target.closest('[data-price-apply]')) {
      const lo = Number($('[data-price="min"]')?.value) || 0;
      const hi = Number($('[data-price="max"]')?.value) || 0;
      state.min = lo;
      state.max = hi && hi >= lo ? hi : 0;
      state.shown = PAGE;
      render();
      return;
    }

    if (e.target.closest('[data-load-more]')) {
      const from = state.shown;
      state.shown += PAGE;
      // Appended, not re-rendered, and nothing is focused or scrolled to
      // afterwards: the click leaves the visitor exactly where they were
      // standing, with the next page of records now below them.
      // Paging stays out of the shareable URL.
      appendResults(currentResults(), from);
    }
  });

  let searchTimer = 0;
  searchInput?.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = searchInput.value.trim();
      state.shown = PAGE;
      render({ pushUrl: true, replaceUrl: true });
    }, 180);
  });

  searchInput?.closest('form')?.addEventListener('submit', (e) => e.preventDefault());

  sortSelect?.addEventListener('change', () => {
    state.sort = sortSelect.value;
    render();
  });

  // Back / forward must restore the filtered view.
  window.addEventListener('popstate', () => {
    readURL();
    render({ pushUrl: false });
  });

  /* ---------------- mobile filter sheet ---------------- */

  const sheet = $('#filterSheet');
  if (sheet) {
    const overlay = createOverlay({
      panel: sheet,
      scrim: $('#scrim'),
      triggers: $$('[data-open-filters]'),
      closers: $$('[data-close-filters]', sheet),
      initialFocus: () => $('.filters__legend', sheet),
    });
    $('[data-apply-filters]', sheet)?.addEventListener('click', () => overlay.close());
  }

  /* ---------------- go ---------------- */

  readURL();
  if (sortSelect) {
    sortSelect.innerHTML = SORTS.map((s) => `<option value="${s.value}">${esc(s.label)}</option>`).join('');
  }
  render({ pushUrl: true, replaceUrl: true });
}

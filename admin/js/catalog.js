/* ==========================================================================
   catalog.js — the Proizvodi section.

   The catalogue is not duplicated here. data/products.json stays the base,
   and Supabase holds one row per edited title carrying only the fields that
   differ from it. Open a product, change the price, and what gets stored is
   { price: 5200 } — not another copy of the record.

   Slugs are the public URLs of the product pages, so an existing product's
   slug is read-only. A new product gets to choose one, once.
   ========================================================================== */

import * as api from './api.js';
import { SITE_BASE } from '../config.js';
import { $, el, clear, toast, confirmDialog, debounce } from './ui.js';
import { pickMedia, loadMedia, mediaById, thumbUrl } from './media.js';
import { PRODUCT_IMAGE_HINT } from './schema.js';

const PAGE = 30;

/* Everything the CMS may set. Mirrors PRODUCT_FIELDS in tools/content.py —
   a field missing from one side is a field that silently never ships. */
const FIELDS = [
  'artist', 'title', 'price', 'salePrice', 'onSale', 'available', 'condition',
  'format', 'genre', 'year', 'country', 'category', 'notes', 'tracklist',
  'label', 'catalogNumber', 'stock', 'gallery', 'buyLabel', 'buyState',
  'hidden', 'featured', 'related', 'seoTitle', 'seoDescription',
];

const CATEGORIES = [
  ['ploce', 'Ploče'], ['diskovi', 'Diskovi'], ['majice', 'Majice'],
  ['solje', 'Šolje'], ['ostalo', 'Ostalo'],
];

const BUY_STATES = [
  ['auto', 'Prati dostupnost'],
  ['in', 'Uvek dostupno'],
  ['out', 'Uvek rasprodato'],
];

let base = null;            // slug -> catalogue record
let baseOrder = [];         // catalogue order
let edits = new Map();      // slug -> supabase row

/* Does this database gate deletion behind Objavi?
 *
 * True once 0004_delete_via_publish.sql has run, and read off the rows rather
 * than assumed, because the two can be upgraded in either order. It matters
 * more than a cosmetic difference: on a database without that migration,
 * publish_products() has no deletion in its WHERE clause, so a row whose only
 * change is the delete mark cannot be published at all. Counting it as
 * pending leaves Objavi stuck on a number that never goes down and a publish
 * that honestly reports 0 of N — which is exactly what it did. */
let gated = false;
let covers = new Map();     // slug -> { media_id }
let facets = { format: new Set(), genre: new Set(), condition: new Set() };

// The publish button lives in app.js and is driven by syncChrome(). Saving a
// product draft changes whether there is anything to publish, so it has to
// say so — otherwise the button stays disabled until something else happens
// to call syncChrome, which in practice meant reloading the page.
const listeners = new Set();
export const onCatalogChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

/* ------------------------------------------------------------------ data */

async function loadBase() {
  if (base) return base;
  const res = await fetch(`${SITE_BASE}/data/products.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Katalog (data/products.json) nije dostupan.');
  const list = await res.json();
  base = new Map(list.map((p) => [p.slug, p]));
  baseOrder = list.map((p) => p.slug);
  for (const p of list) {
    if (p.format) facets.format.add(p.format);
    if (p.genre) facets.genre.add(p.genre);
    if (p.condition) facets.condition.add(p.condition);
  }
  return base;
}

async function loadEdits() {
  const rows = await api.fetchProductEdits();
  gated = rows.some((r) => 'published_deleted' in r);
  edits = new Map(rows.map((r) => [r.slug, r]));
  const imgs = await api.fetchProductImages();
  covers = new Map(imgs.map((r) => [r.slug, r]));
  // Every path that refreshes the rows ends here, so this is the one place
  // the count can change — and the only place that needs to announce it.
  emit();
}

/** What the product looks like with the unpublished edits applied. */
function effective(slug) {
  const row = edits.get(slug);
  const b = base.get(slug) || {};
  // The slug goes in first so the record always carries one. A title deleted
  // from the catalogue leaves its row behind, and that row's patch holds only
  // the fields that were edited — no artist, no title, no slug. Without this
  // such a record had no name at all, and anything that asked it for one got
  // undefined back.
  return { slug, ...b, ...(row?.draft || {}) };
}

/** Is this product's draft ahead of what the site is serving? */
function pending(slug) {
  const row = edits.get(slug);
  if (!row) return false;

  if (gated) {
    // A deletion is a draft like any other: `deleted` is what was asked for,
    // `published_deleted` is what the site has acted on. While they disagree
    // there is something to publish — and that is also what makes the
    // deletion undoable right up to the moment Objavi is pressed.
    if (!!row.deleted !== !!row.published_deleted) return true;
  }

  // Deleted, and nothing further to publish about it. On a gated database
  // the deletion has been published; on an older one the build applies the
  // flag by itself. Either way the patch underneath no longer matters — the
  // product has no page to apply it to — and counting the row would leave it
  // in the tally for ever.
  if (row.deleted) return false;

  return JSON.stringify(row.draft ?? {}) !== JSON.stringify(row.published ?? null);
}

/** Edit rows only — cheap, and enough for the publish counter. */
export async function preloadEdits() {
  try { await loadEdits(); } catch { /* the section reports it properly */ }
}

export const pendingSlugs = () => [...edits.keys()].filter(pending);

/**
 * Publishes the edited products and then checks that the database agrees.
 *
 * publish_products() returns a run id whether it updated one row or none, so
 * the only honest way to know is to read the rows back. Whatever is still
 * pending afterwards did not publish, and the caller must say so instead of
 * reporting a success.
 *
 * Nothing here touches `draft`: a product that fails to publish keeps its
 * edit, ready to be tried again.
 */
export async function publishPending(note) {
  const requested = pendingSlugs();
  if (!requested.length) return { requested: [], published: [], stillPending: [], runId: null };

  const runId = await api.publishProducts(requested, note);
  await loadEdits();

  const stillPending = requested.filter((slug) => pending(slug));
  const published = requested.filter((slug) => !stillPending.includes(slug));
  return { requested, published, stillPending, runId };
}

export function pendingCount() {
  let n = 0;
  for (const slug of edits.keys()) if (pending(slug)) n += 1;
  return n;
}

/** Only what differs from the catalogue is stored. */
function diffPatch(slug, edited, origin) {
  const b = origin === 'cms' ? {} : (base.get(slug) || {});
  const patch = {};
  for (const key of FIELDS) {
    const next = edited[key];
    if (next === undefined) continue;
    if (JSON.stringify(next) !== JSON.stringify(b[key] ?? undefined)) patch[key] = next;
  }
  if (origin === 'cms') {
    patch.id = edited.id || `cms-${slug}`;
  }
  return patch;
}

// Never undefined: matches() lowercases this for every row the moment a
// search has any text in it, and one undefined threw the whole filter away —
// leaving the full list on screen and search looking dead.
const label = (p) => [p.artist, p.title].filter(Boolean).join(' — ')
  || p.slug || '(bez naziva)';

const slugify = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ------------------------------------------------------------------ view */

export async function renderCatalogView(host) {
  clear(host);
  host.append(
    el('h1', { class: 'page-title', text: 'Proizvodi' }),
    el('p', {
      class: 'page-intro',
      text: 'Katalog iz radnje, sa izmenama koje ovde napravite. Čuva se samo ono što promenite — '
        + 'ostalo ostaje kako je uvezeno. Adresa stranice proizvoda se ne menja.',
    }));

  const status = el('p', { class: 'card__note' });
  const search = el('input', { class: 'input', type: 'search', placeholder: 'Izvođač, naziv ili slug…' });

  const selFormat = el('select', { class: 'input' }, el('option', { value: '' }, 'Svi formati'));
  const selGenre = el('select', { class: 'input' }, el('option', { value: '' }, 'Svi žanrovi'));
  const selState = el('select', { class: 'input' },
    el('option', { value: '' }, 'Sva stanja'),
    el('option', { value: 'in' }, 'Na stanju'),
    el('option', { value: 'out' }, 'Rasprodato'),
    el('option', { value: 'sale' }, 'Na sniženju'));
  const selVis = el('select', { class: 'input' },
    el('option', { value: '' }, 'Sve vidljivosti'),
    el('option', { value: 'visible' }, 'Prikazano'),
    el('option', { value: 'hidden' }, 'Skriveno'),
    el('option', { value: 'featured' }, 'Istaknuto'),
    el('option', { value: 'pending' }, 'Ima nacrt'),
    el('option', { value: 'deleted' }, 'Za brisanje'));

  const list = el('div', { class: 'items' });
  const more = el('button', { class: 'btn btn--sm', type: 'button', hidden: true }, 'Prikaži još');

  host.append(el('div', { class: 'card' },
    el('div', { class: 'card__head' },
      el('h2', { class: 'card__title', text: 'Katalog' }),
      status),
    el('div', { style: 'display:flex;gap:.5rem;flex-wrap:wrap;align-items:flex-end' },
      el('button', {
        class: 'btn btn--sm btn--primary', type: 'button',
        onclick: () => openEditor(null, repaint),
      }, 'Novi proizvod')),
    el('label', { class: 'field', style: 'margin-top:.8rem' },
      el('span', { class: 'field__label', text: 'Pretraga' }), search),
    el('div', { class: 'grid-2', style: 'margin-top:.7rem' },
      selFormat, selGenre, selState, selVis),
    el('div', { style: 'height:1rem' }),
    list, more));

  let shown = PAGE;

  function matches() {
    const q = search.value.trim().toLowerCase();
    return baseOrder
      .concat([...edits.keys()].filter((s) => !base.has(s)))
      .filter((slug) => {
        const row = edits.get(slug);
        const p = effective(slug);
        if (q && !(label(p).toLowerCase().includes(q) || slug.includes(q))) return false;
        if (selFormat.value && p.format !== selFormat.value) return false;
        if (selGenre.value && p.genre !== selGenre.value) return false;
        if (selState.value === 'in' && !p.available) return false;
        if (selState.value === 'out' && p.available) return false;
        if (selState.value === 'sale' && !(p.onSale && p.salePrice)) return false;
        if (selVis.value === 'hidden' && !p.hidden) return false;
        if (selVis.value === 'visible' && p.hidden) return false;
        if (selVis.value === 'featured' && !p.featured) return false;
        if (selVis.value === 'pending' && !pending(slug)) return false;
        if (selVis.value === 'deleted' && !(row?.deleted || row?.published_deleted)) return false;
        return true;
      });
  }

  function repaint() {
    const hits = matches();
    clear(list);
    status.textContent = `${hits.length} prikazano · ${base.size} u katalogu · ${pendingCount()} čeka objavu`;

    if (!hits.length) {
      list.append(el('p', { class: 'empty-note', text: 'Nema rezultata.' }));
      more.hidden = true;
      return;
    }
    for (const slug of hits.slice(0, shown)) list.append(row(slug, repaint));
    more.hidden = hits.length <= shown;
    more.textContent = `Prikaži još (${hits.length - shown})`;
  }

  more.addEventListener('click', () => { shown += PAGE; repaint(); });
  search.addEventListener('input', debounce(() => { shown = PAGE; repaint(); }, 200));
  for (const sel of [selFormat, selGenre, selState, selVis]) {
    sel.addEventListener('change', () => { shown = PAGE; repaint(); });
  }

  list.append(el('p', { class: 'empty-note', text: 'Učitavanje kataloga…' }));
  try {
    await Promise.all([loadBase(), loadEdits(), loadMedia()]);
    for (const f of [...facets.format].sort()) selFormat.append(el('option', { value: f }, f));
    for (const g of [...facets.genre].sort()) selGenre.append(el('option', { value: g }, g));
    repaint();
  } catch (err) {
    clear(list).append(el('p', { class: 'empty-note', text: err.message }));
  }
}

const money = (v) => (v == null || v === '' ? '—' : `${Number(v).toLocaleString('sr-RS')} RSD`);

function row(slug, repaint) {
  const p = effective(slug);
  const er = edits.get(slug);
  const cover = covers.get(slug);
  const media = cover ? mediaById(cover.media_id) : null;

  // Two separate facts, and the badge has to say which: `deleted` is what was
  // asked for, `published_deleted` is what the site has actually acted on.
  // On a database without 0004 there is only one fact to report: the build
  // applies the mark on its own, so there is no waiting and no undoing.
  const marked = !!er?.deleted;
  const gone = gated ? !!er?.published_deleted : marked;

  const badges = [
    marked && !gone && ['pill--draft', 'brisanje čeka objavu'],
    marked && gone && ['pill--hidden', 'obrisano'],
    !marked && gone && ['pill--draft', 'vraćanje čeka objavu'],
    pending(slug) && !marked && !gone && ['pill--draft', 'nacrt'],
    p.hidden && ['pill--hidden', 'skriveno'],
    p.featured && ['pill--live', 'istaknuto'],
    !p.available && ['', 'rasprodato'],
    p.onSale && p.salePrice && ['pill--draft', 'sniženo'],
  ].filter(Boolean);

  return el('div', { class: `item${p.hidden || marked || gone ? ' is-hidden' : ''}` },
    el('div', { class: 'img-slot' },
      media
        ? el('img', { class: 'img-slot__preview', src: thumbUrl(media, 160), alt: '', loading: 'lazy' })
        : el('div', { class: 'img-slot__preview' }),
      el('div', {},
        el('p', { class: 'item__name', text: label(p) }),
        el('p', { class: 'field__help', text: `${slug} · ${money(p.onSale && p.salePrice ? p.salePrice : p.price)}` }),
        el('div', { style: 'display:flex;gap:.3rem;flex-wrap:wrap;margin-top:.35rem' },
          ...badges.map(([cls, txt]) => el('span', { class: `pill ${cls}`, text: txt }))),
        el('div', { style: 'display:flex;gap:.4rem;margin-top:.55rem;flex-wrap:wrap' },
          el('button', { class: 'btn btn--sm', type: 'button', onclick: () => openEditor(slug, repaint) }, 'Uredi'),
          el('a', {
            class: 'btn btn--sm', href: `${SITE_BASE}/proizvod/${slug}/`,
            target: '_blank', rel: 'noopener',
          }, 'Otvori stranicu')))));
}

/* ---------------------------------------------------------------- editor */

function field(labelText, control, help) {
  return el('label', { class: 'field' },
    el('span', { class: 'field__label', text: labelText }),
    control,
    help ? el('span', { class: 'field__help', text: help }) : null);
}

const input = (value, props = {}) =>
  el('input', { class: 'input', type: 'text', value: value ?? '', ...props });

function openEditor(slug, afterSave) {
  const isNew = !slug;
  const er = slug ? edits.get(slug) : null;
  const origin = isNew ? 'cms' : (er?.origin || 'catalog');
  const p = isNew
    ? { category: 'ostalo', condition: 'Novo', currency: 'RSD', available: false,
        onSale: false, price: null, tracklist: [], notes: '', buyState: 'auto' }
    : effective(slug);

  // Edited in place; only the difference from the catalogue is ever stored.
  const draft = JSON.parse(JSON.stringify(p));

  $('#modalTitle').textContent = isNew ? 'Novi proizvod' : label(p);
  const body = clear($('#modalBody'));

  const slugInput = input(isNew ? '' : slug, { disabled: !isNew });
  const errBox = el('p', { class: 'field__err' });

  const bind = (key, control, parse = (v) => v) => {
    control.addEventListener('input', () => { draft[key] = parse(control.value); });
    control.addEventListener('change', () => { draft[key] = parse(control.value); });
    return control;
  };

  const num = (v) => (v === '' ? null : Number(v));
  const check = (key, labelText) => {
    const box = el('input', { type: 'checkbox', checked: !!draft[key] });
    box.addEventListener('change', () => { draft[key] = box.checked; });
    return el('label', { style: 'display:flex;gap:.45rem;align-items:center;font-size:13px' },
      box, labelText);
  };

  /* --- tracklist, one line per track ------------------------------------ */
  const tracks = el('textarea', { class: 'input', rows: 6 });
  tracks.value = (draft.tracklist || []).join('\n');
  tracks.addEventListener('input', () => {
    draft.tracklist = tracks.value.split('\n').map((s) => s.trim()).filter(Boolean);
  });

  /* --- related, one slug per line --------------------------------------- */
  const related = el('textarea', { class: 'input', rows: 3 });
  related.value = (draft.related || []).join('\n');
  const relatedErr = el('span', { class: 'field__err' });
  related.addEventListener('input', () => {
    const slugs = related.value.split('\n').map((s) => s.trim()).filter(Boolean);
    draft.related = slugs;
    const unknown = slugs.filter((s) => !base.has(s) && !edits.has(s));
    relatedErr.textContent = unknown.length
      ? `Ne postoje: ${unknown.slice(0, 4).join(', ')}` : '';
  });

  /* --- cover ------------------------------------------------------------
     The cover is keyed by slug in its own table, and a product being created
     has no slug yet. That is why this used to be disabled for a new product —
     which left no way to give one a cover at the moment you are making it,
     and said so only in a tooltip nobody sees on a phone.

     The choice is held here instead and written when the draft is saved, by
     which point the slug exists. Closing without saving writes nothing, which
     is also how the rest of the form behaves. */
  let coverChange;          // undefined = untouched, row = set, null = remove

  const coverHost = el('div', { class: 'img-slot' });
  const drawCover = () => {
    clear(coverHost);
    const stored = slug ? covers.get(slug) : null;
    const media = coverChange === undefined
      ? (stored ? mediaById(stored.media_id) : null)
      : coverChange;

    coverHost.append(
      media
        ? el('img', { class: 'img-slot__preview', src: thumbUrl(media, 200), alt: '' })
        : el('div', { class: 'img-slot__preview' }),
      el('div', {},
        el('p', { class: 'field__help', text: `Preporuka: ${PRODUCT_IMAGE_HINT.recommended}` }),
        coverChange !== undefined
          ? el('p', { class: 'field__help', text: 'Primenjuje se kada sačuvate nacrt.' })
          : null,
        el('div', { style: 'display:flex;gap:.4rem;margin-top:.5rem;flex-wrap:wrap' },
          el('button', {
            class: 'btn btn--sm', type: 'button',
            onclick: async () => {
              const picked = await pickMedia({ title: 'Omot', hint: PRODUCT_IMAGE_HINT });
              if (!picked) return;
              coverChange = picked;
              drawCover();
            },
          }, media ? 'Zameni omot' : 'Dodaj omot'),
          media
            ? el('button', {
              class: 'btn btn--sm', type: 'button',
              onclick: () => { coverChange = null; drawCover(); },
            }, 'Ukloni omot')
            : null)));
  };
  drawCover();

  /** Writes the held choice once the product has a slug. */
  async function applyCover(targetSlug) {
    if (coverChange === undefined) return;
    if (coverChange === null) {
      await api.clearProductImage(targetSlug);
      covers.delete(targetSlug);
    } else {
      await api.setProductImage(targetSlug, coverChange.id);
      covers.set(targetSlug, { slug: targetSlug, media_id: coverChange.id });
    }
  }

  /* --- gallery ---------------------------------------------------------- */
  const galleryHost = el('div');
  const drawGallery = () => {
    clear(galleryHost);
    const ids = draft.gallery || [];
    const grid = el('div', { class: 'media-grid' });
    for (const [i, id] of ids.entries()) {
      const m = mediaById(id);
      grid.append(el('div', { class: 'media-tile' },
        m ? el('img', { class: 'media-tile__img', src: thumbUrl(m, 160), alt: '', loading: 'lazy' })
          : el('div', { class: 'media-tile__img' }),
        el('button', {
          class: 'btn btn--sm', type: 'button',
          onclick: () => { ids.splice(i, 1); draft.gallery = ids; drawGallery(); },
        }, 'Ukloni')));
    }
    galleryHost.append(
      ids.length ? grid : el('p', { class: 'field__help', text: 'Još nema dodatnih fotografija.' }),
      el('button', {
        class: 'btn btn--sm', type: 'button', style: 'margin-top:.5rem',
        onclick: async () => {
          const picked = await pickMedia({ title: 'Dodatna fotografija', hint: PRODUCT_IMAGE_HINT });
          if (!picked) return;
          draft.gallery = [...(draft.gallery || []), picked.id];
          drawGallery();
        },
      }, 'Dodaj fotografiju'));
  };
  drawGallery();

  /* --- free text ------------------------------------------------------- */
  const notesTa = el('textarea', { class: 'input', rows: 5 });
  notesTa.value = draft.notes || '';
  notesTa.addEventListener('input', () => { draft.notes = notesTa.value; });

  const seoDescTa = el('textarea', { class: 'input', rows: 2 });
  seoDescTa.value = draft.seoDescription || '';
  seoDescTa.addEventListener('input', () => { draft.seoDescription = seoDescTa.value; });

  const section = (title, ...kids) =>
    el('div', { class: 'card', style: 'margin-top:.9rem' },
      el('div', { class: 'card__head' }, el('h3', { class: 'card__title', text: title })),
      ...kids);

  const selectOf = (options, value) =>
    el('select', { class: 'input' },
      ...options.map(([v, t]) => el('option', { value: v, selected: v === value }, t)));

  body.append(
    errBox,

    section('Osnovno',
      el('div', { class: 'grid-2' },
        field('Izvođač', bind('artist', input(draft.artist))),
        field('Naziv albuma', bind('title', input(draft.title)))),
      field('Adresa stranice (slug)', slugInput,
        isNew
          ? 'Postaje /proizvod/<slug>/. Kasnije se ne menja, da link ne pukne.'
          : 'Ne može se menjati — stranica je već na toj adresi.'),
      el('div', { class: 'grid-2' },
        field('Kategorija', bind('category', selectOf(CATEGORIES, draft.category))),
        field('Format', bind('format', input(draft.format), (v) => v)),
        field('Žanr', bind('genre', input(draft.genre))),
        field('Godina', bind('year', input(draft.year, { type: 'number' }), num)),
        field('Zemlja', bind('country', input(draft.country))),
        field('Stanje', bind('condition', input(draft.condition))),
        field('Izdavačka kuća', bind('label', input(draft.label))),
        field('Kataloški broj', bind('catalogNumber', input(draft.catalogNumber))))),

    section('Cena i lager',
      el('div', { class: 'grid-2' },
        field('Cena', bind('price', input(draft.price, { type: 'number', min: '0' }), num),
          'Kada je sniženje uključeno, ovo je precrtana stara cena.'),
        field('Snižena cena', bind('salePrice', input(draft.salePrice, { type: 'number', min: '0' }), num)),
        field('Količina na lageru', bind('stock', input(draft.stock, { type: 'number', min: '0' }), num),
          'Kada je upisana, ona odlučuje: 0 znači rasprodato, bez obzira na kvačicu ispod. '
          + 'Korpa tada ne da da se naruči više primeraka nego što ih ima. Prazno = radi kvačica.')),
      el('div', { style: 'display:grid;gap:.4rem;margin-top:.7rem' },
        check('onSale', 'Na sniženju'),
        check('available', 'Na stanju'))),

    section('Dugme za poručivanje',
      el('div', { class: 'grid-2' },
        field('Tekst dugmeta', bind('buyLabel', input(draft.buyLabel)), 'Prazno = „Dodaj u korpu”.'),
        field('Stanje dugmeta', bind('buyState', selectOf(BUY_STATES, draft.buyState || 'auto'))))),

    section('Prikaz',
      el('div', { style: 'display:grid;gap:.4rem' },
        check('hidden', 'Sakriveno — nema stranicu, ne pojavljuje se u katalogu ni u sitemap-u'),
        check('featured', 'Istaknuto'))),

    section('Opis', field('Tekst', notesTa)),

    section('Numere', field('Jedna po redu', tracks, 'Npr. A1 No Bitter End')),

    section('Omot', coverHost),
    section('Dodatne fotografije', galleryHost),

    section('Povezani naslovi',
      field('Slugovi, jedan po redu', related), relatedErr),

    section('SEO',
      field('Naslov', bind('seoTitle', input(draft.seoTitle)), 'Prazno = sastavlja se automatski.'),
      field('Opis', seoDescTa)),
  );

  const foot = clear($('#modalFoot'));

  /* --- delete, and taking it back -------------------------------------
     Deletion is a draft state: it is written to `deleted`, the build reads
     `published_deleted`, and publishing is what moves one to the other. That
     is what makes the second button below possible — before, the mark was
     applied by the next build regardless, so there was nothing to undo. */
  if (!isNew) {
    foot.append(er?.deleted
      ? el('button', {
        class: 'btn', type: 'button',
        onclick: async () => {
          try {
            await api.markProductDeleted(slug, false);
            await loadEdits();
            $('#modal').hidden = true;
            toast(!gated
              ? 'Brisanje otkazano. Proizvod se vraća pri sledećoj izgradnji sajta.'
              : er.published_deleted
                ? 'Brisanje otkazano. Objavite da se proizvod vrati na sajt.'
                : 'Brisanje otkazano. Proizvod nije ni sklonjen sa sajta.', 'ok');
            afterSave?.();
          } catch (err) { toast(err.message, 'err'); }
        },
      }, 'Otkaži brisanje')
      : el('button', {
        class: 'btn btn--danger', type: 'button',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'Brisanje proizvoda',
            body: `Obrisati „${label(p)}”? `
              + (gated
                ? 'Stranica ostaje na sajtu dok ne kliknete Objavi, a do tada se brisanje '
                  + 'može otkazati. Posle objave adresa /proizvod/' + slug + '/ više neće postojati.'
                : 'Stranica nestaje pri sledećoj izgradnji sajta, i bez objavljivanja — '
                  + 'migracija 0004 nije pokrenuta. Adresa /proizvod/' + slug
                  + '/ više neće postojati.'),
            confirmLabel: 'Obriši', danger: true,
          });
          if (!ok) return;
          try {
            if (!edits.has(slug)) await api.saveProductDraft(slug, {}, { origin });
            await api.markProductDeleted(slug, true);
            await loadEdits();
            $('#modal').hidden = true;
            toast('Označeno za brisanje. Objavite da nestane sa sajta.', 'ok');
            afterSave?.();
          } catch (err) { toast(err.message, 'err'); }
        },
      }, 'Obriši'));
  }

  foot.append(
    el('button', { class: 'btn', type: 'button', onclick: () => { $('#modal').hidden = true; } }, 'Zatvori'),
    el('button', {
      class: 'btn btn--primary', type: 'button',
      onclick: async () => {
        const targetSlug = isNew ? slugify(slugInput.value) : slug;
        errBox.textContent = '';

        if (isNew) {
          if (!targetSlug) { errBox.textContent = 'Slug je obavezan.'; return; }
          if (base.has(targetSlug) || edits.has(targetSlug)) {
            errBox.textContent = `Slug „${targetSlug}” već postoji.`; return;
          }
          slugInput.value = targetSlug;
        }

        try {
          const patch = diffPatch(targetSlug, draft, origin);
          await api.saveProductDraft(targetSlug, patch, { origin });
          // Only now does the slug exist, so the cover can be attached to it.
          await applyCover(targetSlug);
          await loadEdits();
          $('#modal').hidden = true;
          toast('Nacrt sačuvan. Nije još na sajtu — kliknite Objavi.', 'ok');
          afterSave?.();
        } catch (err) { errBox.textContent = err.message; }
      },
    }, 'Sačuvaj nacrt'));

  $('#modal').hidden = false;
}

export { openEditor };

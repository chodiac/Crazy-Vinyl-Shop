/* ==========================================================================
   orders.js — the Porudžbine section.

   Orders arrive from the public website through place_order() and land here.
   Nothing in this file publishes anything: an order is not content, the site
   does not render it, and changing its status never triggers a rebuild. That
   is why it sits outside the draft/publish machinery entirely.
   ========================================================================== */

import * as api from './api.js';
import { $, el, clear, toast, confirmDialog, dateTime, debounce } from './ui.js';

/* The database stores short English keys; the panel is in Serbian. Keeping
   the keys ASCII keeps the SQL, the check constraint and the URL hash free of
   encoding questions. */
const STATUS = [
  ['new', 'Nova', 'pill--draft'],
  ['confirmed', 'Potvrđena', 'pill--live'],
  ['shipped', 'Poslata', 'pill--live'],
  ['delivered', 'Isporučena', ''],
  ['cancelled', 'Otkazana', 'pill--hidden'],
];
const statusLabel = (k) => (STATUS.find((s) => s[0] === k) || [, k])[1];
const statusPill = (k) => (STATUS.find((s) => s[0] === k) || [, , ''])[2];

const listeners = new Set();
export const onOrdersChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

let newCount = 0;
export const newOrderCount = () => newCount;

/** Cheap enough to run at boot: one counting query, no rows transferred. */
export async function preloadOrders() {
  try {
    newCount = await api.countNewOrders();
    emit();
  } catch { /* the section reports a real error properly */ }
}

const money = (v, cur = 'RSD') =>
  (v == null || v === '' ? '—' : `${Number(v).toLocaleString('sr-RS')} ${cur}`);

/* ------------------------------------------------------------------ view */

export async function renderOrdersView(host) {
  clear(host);
  host.append(
    el('h1', { class: 'page-title', text: 'Porudžbine' }),
    el('p', {
      class: 'page-intro',
      text: 'Narudžbenice sa sajta. Stižu same — ne treba ništa objavljivati. '
        + 'Kupac je kontaktiran tek kada ga vi pozovete ili mu pišete.',
    }));

  const status = el('p', { class: 'card__note' });
  const search = el('input', {
    class: 'input', type: 'search',
    placeholder: 'Broj, ime, e-mail, telefon ili grad…',
  });
  const selStatus = el('select', { class: 'input' },
    el('option', { value: '' }, 'Svi statusi'),
    ...STATUS.map(([v, t]) => el('option', { value: v }, t)));

  const list = el('div', { class: 'items' });

  host.append(el('div', { class: 'card' },
    el('div', { class: 'card__head' },
      el('h2', { class: 'card__title', text: 'Pristigle narudžbenice' }),
      status),
    el('label', { class: 'field', style: 'margin-top:.8rem' },
      el('span', { class: 'field__label', text: 'Pretraga' }), search),
    el('div', { class: 'grid-2', style: 'margin-top:.7rem' }, selStatus),
    el('div', { style: 'height:1rem' }),
    list));

  let rows = [];

  function matches() {
    const q = search.value.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((o) => [
      o.reference, o.customer_name, o.customer_email,
      o.customer_phone, o.customer_city,
    ].some((v) => String(v || '').toLowerCase().includes(q)));
  }

  function repaint() {
    const hits = matches();
    clear(list);
    const fresh = rows.filter((o) => o.status === 'new').length;
    status.textContent = `${hits.length} prikazano · ${rows.length} ukupno · ${fresh} novih`;
    if (!hits.length) {
      list.append(el('p', {
        class: 'empty-note',
        text: rows.length ? 'Nema rezultata.' : 'Još nema nijedne narudžbenice.',
      }));
      return;
    }
    for (const o of hits) list.append(row(o, reload));
  }

  async function reload() {
    clear(list).append(el('p', { class: 'empty-note', text: 'Učitavanje…' }));
    try {
      rows = await api.fetchOrders({ status: selStatus.value });
      newCount = rows.filter((o) => o.status === 'new').length;
      emit();
      repaint();
    } catch (err) {
      clear(list).append(el('p', {
        class: 'empty-note',
        text: `Narudžbenice nisu dostupne: ${err.message}`,
      }));
    }
  }

  search.addEventListener('input', debounce(repaint, 200));
  selStatus.addEventListener('change', reload);
  await reload();
}

function row(o, reload) {
  const count = Array.isArray(o.items)
    ? o.items.reduce((n, l) => n + (Number(l.qty) || 0), 0) : 0;

  return el('div', { class: `item${o.status === 'cancelled' ? ' is-hidden' : ''}` },
    el('div', {},
      el('p', { class: 'item__name', text: `${o.reference} — ${o.customer_name}` }),
      el('p', {
        class: 'field__help',
        text: `${dateTime(o.created_at)} · ${count} ${count === 1 ? 'stavka' : 'stavki'} `
          + `· ${money(o.subtotal, o.currency)} · ${o.customer_city}, ${o.customer_country}`,
      }),
      el('div', { style: 'display:flex;gap:.3rem;flex-wrap:wrap;margin-top:.35rem' },
        el('span', { class: `pill ${statusPill(o.status)}`, text: statusLabel(o.status) }),
        o.admin_note ? el('span', { class: 'pill', text: 'ima belešku' }) : null),
      el('div', { style: 'display:flex;gap:.4rem;margin-top:.55rem;flex-wrap:wrap' },
        el('button', {
          class: 'btn btn--sm', type: 'button', onclick: () => openOrder(o, reload),
        }, 'Otvori'),
        el('a', { class: 'btn btn--sm', href: `tel:${o.customer_phone}` }, 'Pozovi'),
        el('a', {
          class: 'btn btn--sm',
          href: `mailto:${encodeURIComponent(o.customer_email)}`
            + `?subject=${encodeURIComponent('Crazy Vinyl Shop — narudžbenica ' + o.reference)}`,
        }, 'E-mail'))));
}

/* ---------------------------------------------------------------- detail */

function line(labelText, value) {
  return el('div', { style: 'display:grid;gap:.15rem' },
    el('span', { class: 'field__label', text: labelText }),
    el('span', { class: 't-body', text: value || '—' }));
}

function openOrder(o, reload) {
  $('#modalTitle').textContent = `${o.reference} — ${o.customer_name}`;
  const body = clear($('#modalBody'));

  const section = (title, ...kids) =>
    el('div', { class: 'card', style: 'margin-top:.9rem' },
      el('div', { class: 'card__head' }, el('h3', { class: 'card__title', text: title })),
      ...kids);

  /* --- what was ordered ------------------------------------------------- */
  const items = Array.isArray(o.items) ? o.items : [];
  const itemList = el('div', { style: 'display:grid;gap:.5rem' },
    ...items.map((l) => el('div', {
      style: 'display:flex;justify-content:space-between;gap:1rem;align-items:baseline',
    },
    el('span', {},
      el('strong', { text: [l.artist, l.title].filter(Boolean).join(' — ') || l.slug }),
      el('span', { class: 'field__help', text: ` ${l.slug} × ${l.qty}` })),
    el('span', { class: 't-body', text: money(l.price, o.currency) }))));

  // Two figures, because only one of them is trustworthy. `subtotal` was
  // recomputed in the database from the submitted lines; `claimed_total` is
  // what the browser said it all came to. They differ only if someone edited
  // the request on the way, which is worth seeing rather than hiding.
  const mismatch = o.claimed_total != null
    && Math.abs(Number(o.claimed_total) - Number(o.subtotal)) > 0.01;

  /* --- status ------------------------------------------------------------ */
  const selStatus = el('select', { class: 'input' },
    ...STATUS.map(([v, t]) => el('option', { value: v, selected: v === o.status }, t)));
  const noteTa = el('textarea', { class: 'input', rows: 3 });
  noteTa.value = o.admin_note || '';

  body.append(
    section('Kupac',
      el('div', { class: 'grid-2' },
        line('Ime', o.customer_name),
        line('E-mail', o.customer_email),
        line('Telefon', o.customer_phone),
        line('Država', o.customer_country),
        line('Grad', o.customer_city),
        line('Adresa', o.customer_address)),
      o.customer_note
        ? el('div', { style: 'margin-top:.7rem' }, line('Napomena kupca', o.customer_note))
        : null),

    section('Stavke', itemList.children.length ? itemList
      : el('p', { class: 'field__help', text: 'Nema stavki.' })),

    section('Iznos',
      el('div', { class: 'grid-2' },
        line('Zbir stavki (izračunat u bazi)', money(o.subtotal, o.currency)),
        line('Iznos koji je poslao pregledač', money(o.claimed_total, o.currency)),
        line('Dostava', (o.delivery && o.delivery.zone) || 'po cenovniku'),
        line('Način plaćanja', o.payment_method || '—')),
      mismatch
        ? el('p', {
          class: 'field__err', style: 'margin-top:.6rem',
          text: 'Iznosi se ne poklapaju. Proverite cene pre potvrde.',
        })
        : null),

    section('Obrada',
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Status' }), selStatus),
      el('label', { class: 'field', style: 'margin-top:.7rem' },
        el('span', { class: 'field__label', text: 'Interna beleška' }), noteTa,
        el('span', { class: 'field__help', text: 'Kupac ovo ne vidi.' })),
      o.handled_at
        ? el('p', { class: 'field__help', text: `Poslednja izmena: ${dateTime(o.handled_at)}` })
        : null),
  );

  const foot = clear($('#modalFoot'));
  foot.append(
    el('button', {
      class: 'btn', type: 'button', onclick: () => { $('#modal').hidden = true; },
    }, 'Zatvori'),
    el('button', {
      class: 'btn btn--primary', type: 'button',
      onclick: async () => {
        const next = selStatus.value;
        if (next === 'cancelled' && o.status !== 'cancelled') {
          const ok = await confirmDialog({
            title: 'Otkazivanje',
            body: `Označiti ${o.reference} kao otkazanu? Kupac o tome neće biti `
              + 'obavešten automatski — javite mu sami.',
            confirmLabel: 'Otkaži porudžbinu', danger: true,
          });
          if (!ok) return;
        }
        try {
          await api.setOrderStatus(o.id, next, noteTa.value.trim());
          $('#modal').hidden = true;
          toast('Sačuvano.', 'ok');
          reload?.();
        } catch (err) { toast(err.message, 'err'); }
      },
    }, 'Sačuvaj'));

  $('#modal').hidden = false;
}

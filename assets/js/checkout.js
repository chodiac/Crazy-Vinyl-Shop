/* ==========================================================================
   checkout.js — order form.

   The live shop takes orders over Post Express (cash on delivery in Serbia,
   export abroad) and has no card gateway, so this keeps that model: validate,
   build the order, hand it over. `submitOrder` is the single seam where a
   backend, e-mail handler or payment provider gets wired in later.
   ========================================================================== */

import { loadSite, formatPrice, formatNumber } from './store.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { $, $$, esc, toast, cart, mountArtwork } from './ui.js';
import { url } from './paths.js';

/* --------------------------------------------------------------------------
   validation
   -------------------------------------------------------------------------- */

const RULES = {
  name: (v) => (v.trim().length >= 3 ? '' : 'Unesite ime i prezime ili naziv firme.'),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim()) ? '' : 'Unesite ispravnu e-mail adresu.'),
  country: (v) => (v ? '' : 'Izaberite državu.'),
  city: (v) => (v.trim().length >= 2 ? '' : 'Unesite grad.'),
  address: (v) => (v.trim().length >= 5 ? '' : 'Unesite adresu za dostavu.'),
  phone: (v) => (v.replace(/[^\d]/g, '').length >= 8 ? '' : 'Unesite kontakt telefon.'),
  note: () => '',
};

function setError(field, message) {
  const wrap = field.closest('.field');
  if (!wrap) return;
  const slot = $('.field__error', wrap);
  wrap.classList.toggle('has-error', Boolean(message));
  field.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (slot) slot.textContent = message;
}

function validateField(field) {
  const rule = RULES[field.name];
  if (!rule) return true;
  const msg = rule(field.value);
  setError(field, msg);
  return !msg;
}

/* --------------------------------------------------------------------------
   the seam for a real backend
   -------------------------------------------------------------------------- */

/** The customer's own copy, so "what did I order" survives a closed tab. */
function keepLocalCopy(order) {
  try {
    const key = 'cvs.orders.v1';
    const prev = JSON.parse(localStorage.getItem(key) || '[]');
    prev.push(order);
    localStorage.setItem(key, JSON.stringify(prev.slice(-20)));
  } catch { /* storage unavailable — nothing depends on this */ }
}

/**
 * Hand the order to the shop.
 *
 * This used to write the order into the customer's own localStorage and
 * report success. Nobody at the shop ever saw it. The site is static files on
 * GitHub Pages and has no server of its own, so the order goes to the one
 * server there is: place_order() in Supabase, called straight over PostgREST
 * with the public anon key. That function validates the payload and inserts
 * the row; the anonymous role cannot touch the orders table by any other
 * means, and cannot read it at all.
 *
 * It returns the failure honestly. The caller keeps the cart and shows no
 * receipt unless the order actually landed — a receipt for an order nobody
 * received is worse than an error.
 */
async function submitOrder(order, honeypot) {
  keepLocalCopy(order);

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return {
      ok: false,
      reason: 'Poručivanje preko sajta trenutno nije dostupno.',
      detail: 'assets/js/config.js nije popunjen',
    };
  }

  const payload = {
    ...order.customer,
    company_website: honeypot || '',
    items: order.items,
    delivery: order.delivery,
    paymentMethod: order.paymentMethod,
    total: order.total,
    currency: order.currency,
  };

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/place_order`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_order: payload }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) {
      // 23514 is the check_violation place_order() raises for a payload it
      // refuses, and its message is written for the customer ("E-mail adresa
      // nije ispravna"). Anything else is ours to fix, not theirs to read, so
      // it goes to the console and they get a sentence they can act on.
      const mine = body?.code === '23514' && body?.message;
      return {
        ok: false,
        reason: mine || 'Porudžbina nije stigla do radnje.',
        detail: body?.message || `HTTP ${res.status}`,
      };
    }
    // The stored reference is the one the database minted, not the one the
    // browser guessed, so the number on the receipt is the number the shop
    // can look up.
    return { ok: true, reference: body.reference || order.reference };
  } catch (err) {
    return {
      ok: false,
      reason: 'Veza sa radnjom nije uspela. Proverite internet.',
      detail: err.message || String(err),
    };
  }
}

/* --------------------------------------------------------------------------
   page
   -------------------------------------------------------------------------- */

export async function initCheckout() {
  const form = $('#checkoutForm');
  if (!form) return;

  const site = await loadSite();
  const summaryHost = $('#orderSummary');
  const countrySelect = $('#country', form);
  const emptyNotice = $('#checkoutEmpty');
  const receipt = $('#checkoutReceipt');
  const layout = $('#checkoutLayout');

  /* ---- country list, grouped by the shop's delivery zones ---- */

  if (countrySelect) {
    countrySelect.innerHTML = `<option value="">Izaberite državu</option>${
      (site.checkout.zones || []).map((z) => `
        <optgroup label="${esc(z.cost === null ? `${z.label} — po cenovniku` : `${z.label} — ${formatNumber(z.cost)} RSD`)}">
          ${z.countries.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </optgroup>`).join('')}`;
    countrySelect.value = 'Srbija';
  }

  /* ---- order summary, recalculated on every change ---- */

  function delivery() {
    return cart.deliveryFor(site, countrySelect?.value || '');
  }

  function renderSummary() {
    const state = cart.getState();
    if (!summaryHost) return;

    if (!state.lines.length) {
      summaryHost.innerHTML = '';
      return;
    }

    const { cost, payOnDelivery, zone } = delivery();
    const total = state.subtotal + (cost || 0);

    summaryHost.innerHTML = `
      <h2 class="summary__title">Narudžbenica</h2>
      <div>
        ${state.lines.map((l) => `
          <div class="order-line">
            <span>
              ${l.artist ? `<strong>${esc(l.artist)}</strong> ` : ''}${esc(l.title || l.slug)}
              <span class="order-line__q">× ${l.qty}</span>
            </span>
            <span class="order-line__p">${formatPrice(l.lineTotal)}</span>
          </div>`).join('')}
      </div>
      <div class="totals">
        <div class="totals__row"><span>Međuzbir (${state.count})</span><span>${formatPrice(state.subtotal)}</span></div>
        <div class="totals__row">
          <span>Dostava${zone ? ` — ${esc(zone.label)}` : ''}</span>
          <span>${payOnDelivery ? 'po cenovniku' : (cost ? formatPrice(cost) : '—')}</span>
        </div>
        <div class="totals__row totals__row--grand">
          <span>Ukupno</span>
          <span>${formatPrice(total)}${payOnDelivery ? ' + ptt' : ''}</span>
        </div>
      </div>
      ${payOnDelivery ? `
        <p class="notice">
          Za Srbiju se troškovi dostave obračunavaju po
          <a href="${esc(site.checkout.priceListUrl)}" target="_blank" rel="noopener">cenovniku Post Express-a</a>
          i plaćaju kuriru pouzećem.
        </p>` : ''}`;
  }

  // Once an order goes through the cart empties, but the receipt — not the
  // "cart is empty" notice — is what the buyer needs to see.
  let placed = false;

  cart.subscribe(() => {
    if (placed) return;
    const state = cart.getState();
    const empty = state.lines.length === 0;
    if (emptyNotice) emptyNotice.hidden = !empty;
    if (layout) layout.hidden = empty;
    renderSummary();
  });

  countrySelect?.addEventListener('change', renderSummary);

  /* ---- validation wiring ---- */

  $$('input, select, textarea', form).forEach((field) => {
    field.addEventListener('blur', () => validateField(field));
    field.addEventListener('input', () => {
      if (field.closest('.field')?.classList.contains('has-error')) validateField(field);
    });
  });

  /* ---- submit ---- */

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (cart.isEmpty()) {
      toast('Korpa je prazna.', 'err');
      return;
    }

    const fields = $$('input[name], select[name], textarea[name]', form);
    let firstBad = null;
    for (const field of fields) {
      if (!validateField(field) && !firstBad) firstBad = field;
    }
    if (firstBad) {
      firstBad.focus();
      firstBad.scrollIntoView({ block: 'center', behavior: 'smooth' });
      toast('Proverite označena polja.', 'err');
      return;
    }

    const data = new FormData(form);
    const customer = {
      name: String(data.get('name') || '').trim(),
      email: String(data.get('email') || '').trim(),
      country: String(data.get('country') || ''),
      city: String(data.get('city') || '').trim(),
      address: String(data.get('address') || '').trim(),
      phone: String(data.get('phone') || '').trim(),
      note: String(data.get('note') || '').trim(),
    };

    const order = cart.buildOrder(customer, site);
    const submit = $('#checkoutSubmit', form);
    submit?.setAttribute('disabled', '');
    submit && (submit.textContent = 'Šaljem…');

    const res = await submitOrder(order, String(data.get('company_website') || ''));

    if (!res.ok) {
      submit?.removeAttribute('disabled');
      submit && (submit.textContent = 'Potvrdi narudžbenicu');
      // Say what went wrong and leave the cart alone. The customer can press
      // the button again, and the reason tells them whether that is worth
      // doing or whether they should phone.
      toast(`${res.reason} Korpa je sačuvana — pokušajte ponovo ili nas pozovite `
        + `na ${site.store.phone}.`, 'err');
      console.error('[checkout] order not placed:', res.detail || res.reason);
      return;
    }

    // Show the printed receipt, then release the cart.
    placed = true;
    if (receipt) {
      receipt.hidden = false;
      receipt.innerHTML = `
        <p class="eyebrow eyebrow--paper">Narudžbenica primljena</p>
        <h2 class="t-display">Hvala na poručivanju</h2>
        <p class="receipt__code">${esc(res.reference)}</p>
        <p class="t-body" style="max-width:52ch">
          Narudžbenica je zabeležena. Kontaktiramo vas na <strong>${esc(order.customer.email)}</strong>
          radi potvrde i dogovora o isporuci preko Post Express-a.
          Za sve pre toga: <a href="tel:${esc(site.store.phoneHref)}">${esc(site.store.phone)}</a>.
        </p>
        <div style="display:flex;gap:.6rem;flex-wrap:wrap;justify-content:center">
          <a class="btn" href="${esc(url('proizvodi/'))}">Nastavi kupovinu</a>
          <a class="btn btn--ghost" href="${esc(url('kontakt/'))}">Kontakt</a>
        </div>`;
      receipt.scrollIntoView({ block: 'center', behavior: 'smooth' });
      receipt.setAttribute('tabindex', '-1');
      receipt.focus({ preventScroll: true });
    }
    if (layout) layout.hidden = true;
    if (emptyNotice) emptyNotice.hidden = true;
    cart.clear();
    toast('Narudžbenica je poslata');
  });

  renderSummary();
  mountArtwork(document);
}

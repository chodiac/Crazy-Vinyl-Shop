/* ==========================================================================
   pdp.js — product page behaviour.

   The record slides out of the sleeve and keeps turning; the RPM control only
   changes how fast it turns. Nothing here plays audio.
   ========================================================================== */

import { loadProducts, related, findBySlug } from './store.js';
import { $, $$, renderGrid, toast, prefersReducedMotion, initRail } from './ui.js';
import { cart } from './ui.js';
import { initMotion } from './motion.js';

export async function initProduct() {
  const root = $('#pdp');
  if (!root) return;

  /* ---- Numere / Informacije tabs ---- */

  const tabs = $$('.pdp__tab', root);
  const selectTab = (tab, focus) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tab, false));
    tab.addEventListener('keydown', (ev) => {
      let k = -1;
      if (ev.key === 'ArrowRight') k = (i + 1) % tabs.length;
      else if (ev.key === 'ArrowLeft') k = (i - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'Home') k = 0;
      else if (ev.key === 'End') k = tabs.length - 1;
      if (k < 0) return;
      ev.preventDefault();
      selectTab(tabs[k], true);
    });
  });

  const slug = root.dataset.slug;
  const products = await loadProducts();
  const product = findBySlug(products, slug);

  /* ---- sleeve / record interaction ---- */

  const stage = $('.pdp__stage', root);
  if (stage && !prefersReducedMotion()) {
    const out = () => stage.classList.add('is-out');
    const back = () => stage.classList.remove('is-out');
    stage.addEventListener('pointerenter', out);
    stage.addEventListener('pointerleave', back);
    stage.addEventListener('focusin', out);
    stage.addEventListener('focusout', back);
    // touch: tap the sleeve to pull the record out and push it back
    stage.addEventListener('click', () => stage.classList.toggle('is-out'));
  }

  /* ---- RPM: visual speed only ---- */

  const spin = $('.pdp__disc .vinyl__spin', root);
  $$('[data-rpm]', root).forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-rpm]', root).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (spin) spin.dataset.speed = btn.dataset.rpm;
    });
  });

  /* ---- quantity + add to cart ---- */

  const qtyVal = $('#pdpQty', root);
  let qty = 1;

  // How many more may still go in: the stock, less what is in the cart.
  const room = () => (product ? Math.max(0, cart.maxFor(product) - cart.qtyOf(product.slug)) : 0);

  const setQty = (n) => {
    const max = Math.max(1, room());
    qty = Math.min(max, Math.max(1, n));
    if (qtyVal) qtyVal.textContent = String(qty);
    $('[data-qty-dec]', root)?.toggleAttribute('disabled', qty <= 1);
    $('[data-qty-inc]', root)?.toggleAttribute('disabled', qty >= max);
  };

  $('[data-qty-inc]', root)?.addEventListener('click', () => setQty(qty + 1));
  $('[data-qty-dec]', root)?.addEventListener('click', () => setQty(qty - 1));
  setQty(1);

  const addBtn = $('#pdpAdd', root);
  if (addBtn && product) {
    addBtn.addEventListener('click', () => {
      const res = cart.add(product, qty);
      if (!res.ok) {
        toast(res.reason === 'soldout' ? 'Ovaj naslov je rasprodat.'
          : res.reason === 'max' ? 'U korpi je već sva dostupna količina ovog naslova.'
            : 'Nije moguće dodati u korpu.', 'err');
        return;
      }
      const bubble = $('.cart-btn');
      bubble?.classList.add('is-bumped');
      window.setTimeout(() => bubble?.classList.remove('is-bumped'), 500);
      toast(res.capped
        ? `Dodato u korpu (${res.added}): više nema na lageru`
        : `Dodato u korpu (${res.added})`);
      setQty(1);
    });
  }
  // the cart changes from the drawer and from other tabs too
  if (product) cart.subscribe(() => setQty(qty));

  /* ---- related: same crate ---- */

  const relHost = $('#related');
  if (relHost && product) {
    const picks = related(products, product, 8);
    if (picks.length) {
      renderGrid(relHost, picks);
      initRail($('#relatedRail'));
    }
    else relHost.closest('section')?.remove();
  }

  initMotion(document);
}

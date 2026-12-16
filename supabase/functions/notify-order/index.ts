// ===========================================================================
// Edge Function: notify-order
//
// An order used to arrive in complete silence. place_order() wrote the row,
// the customer saw a reference number, and nobody at the shop learned a thing
// until somebody happened to open /admin and look. The first two orders this
// shop ever received both went unnoticed that way. For a shop that is not a
// small gap — a missed order is a lost customer who already chose to buy.
//
// So: a database webhook fires on every insert into public.orders, and this
// function turns that row into an e-mail.
//
// WHY A FUNCTION AND NOT A WEBHOOK STRAIGHT TO THE MAIL SERVICE
//
// A Supabase webhook sends a fixed payload — { type, table, record } — which
// no mail provider understands, and the provider's API key would have to ride
// along in the webhook's headers. Here the key lives in the function's own
// secrets and never leaves the server, which is the same rule the rest of
// this project follows: nothing secret in anything a browser can read.
//
// Deploy from the Supabase dashboard (Edge Functions → Deploy a new
// function), or with the CLI:
//
//   supabase functions deploy notify-order --no-verify-jwt
//
// --no-verify-jwt matters. A database webhook is not a logged-in user and
// carries no JWT; with verification on, every notification would be rejected
// as unauthorised. The shared secret below is what takes its place.
//
// Secrets it needs (Edge Functions → Secrets):
//   ORDER_WEBHOOK_SECRET  any long random string; the same value goes in the
//                         webhook's x-notify-secret header
//   RESEND_API_KEY        from resend.com
//   ORDER_EMAIL_TO        where orders should land, e.g. the shop's Gmail
//   ORDER_EMAIL_FROM      optional; defaults to Resend's shared sender, which
//                         works with no DNS setup but can only deliver to the
//                         address that owns the Resend account. Once
//                         crazyvinylshop.com is verified in Resend, set this
//                         to something like porudzbine@crazyvinylshop.com.
// ===========================================================================

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Crazy Vinyl Shop <onboarding@resend.dev>';

/** Compare two secrets without leaking their length through timing. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const money = (n: unknown, currency: string) => {
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  return `${num.toLocaleString('sr-RS')} ${currency}`;
};

/**
 * Build the e-mail body.
 *
 * Written so the shop can act on it without opening anything: who ordered,
 * what, how much, and how to reach them. The admin link is there for changing
 * the status, not for finding out what the order says.
 */
function emailBody(o: Record<string, unknown>): { subject: string; html: string; text: string } {
  const currency = String(o.currency ?? 'RSD');
  const items = Array.isArray(o.items) ? o.items : [];

  const lines = items.map((raw) => {
    const it = (raw ?? {}) as Record<string, unknown>;
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const title = [it.artist, it.title].filter(Boolean).join(' – ') || String(it.slug ?? 'bez naziva');
    // The right-hand column is what this line costs, not what one copy costs.
    // Showing the unit price there makes the figures stop adding up: two
    // records at 3.500 read as 3.500 next to a total of 11.000, and whoever
    // reads it goes looking for a mistake that is not there.
    const price = Number(it.price);
    const line = Number.isFinite(price) ? price * qty : null;
    return { qty, title: String(title), unit: it.price, line };
  });

  const rows = lines.map((l) =>
    `<tr>
       <td style="padding:6px 12px 6px 0;white-space:nowrap">${esc(l.qty)} ×</td>
       <td style="padding:6px 12px 6px 0">${esc(l.title)}${
         l.qty > 1 ? `<span style="color:#777"> · ${esc(money(l.unit, currency))} po komadu</span>` : ''
       }</td>
       <td style="padding:6px 0;text-align:right;white-space:nowrap">${esc(money(l.line, currency))}</td>
     </tr>`).join('');

  // The browser's figure and the one the database recomputed from the lines.
  // They match in every honest order; when they do not, the shop should see
  // that before it confirms anything rather than after.
  const subtotal = money(o.subtotal, currency);
  const claimed = o.claimed_total == null ? null : money(o.claimed_total, currency);
  const mismatch = claimed !== null && String(claimed) !== String(subtotal);

  const note = String(o.customer_note ?? '').trim();

  const subject = `Nova porudžbina ${o.reference} — ${o.customer_name}`;

  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
  <p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#777">Crazy Vinyl Shop</p>
  <h2 style="margin:0 0 16px;font-size:20px">Nova porudžbina — ${esc(o.reference)}</h2>

  <table style="border-collapse:collapse;margin-bottom:18px">${rows}</table>

  <p style="margin:0 0 4px"><strong>Ukupno: ${esc(subtotal)}</strong></p>
  ${mismatch ? `<p style="margin:0 0 14px;color:#b4451f"><strong>Pažnja:</strong> sajt je prikazao ${esc(claimed)}, a zbir stavki je ${esc(subtotal)}. Proveriti pre potvrde.</p>` : ''}

  <h3 style="margin:18px 0 6px;font-size:15px">Kupac</h3>
  <p style="margin:0">
    ${esc(o.customer_name)}<br>
    <a href="mailto:${esc(o.customer_email)}">${esc(o.customer_email)}</a><br>
    <a href="tel:${esc(String(o.customer_phone ?? '').replace(/[^0-9+]/g, ''))}">${esc(o.customer_phone)}</a>
  </p>

  <h3 style="margin:18px 0 6px;font-size:15px">Dostava</h3>
  <p style="margin:0">
    ${esc(o.customer_address)}<br>
    ${esc(o.customer_city)}, ${esc(o.customer_country)}
  </p>

  ${note ? `<h3 style="margin:18px 0 6px;font-size:15px">Napomena kupca</h3><p style="margin:0;white-space:pre-wrap">${esc(note)}</p>` : ''}

  <p style="margin:22px 0 0;font-size:13px;color:#777">
    Odgovorom na ovaj mejl pišete direktno kupcu.
  </p>
</div>`.trim();

  const text = [
    `Nova porudžbina ${o.reference}`,
    '',
    ...lines.map((l) => `${l.qty} × ${l.title} — ${money(l.line, currency)}`
      + (l.qty > 1 ? `  (${money(l.unit, currency)} po komadu)` : '')),
    '',
    `Ukupno: ${subtotal}`,
    ...(mismatch ? [`PAŽNJA: sajt je prikazao ${claimed}, zbir stavki je ${subtotal}.`] : []),
    '',
    `${o.customer_name}`,
    `${o.customer_email}`,
    `${o.customer_phone}`,
    '',
    `${o.customer_address}`,
    `${o.customer_city}, ${o.customer_country}`,
    ...(note ? ['', 'Napomena kupca:', note] : []),
  ].join('\n');

  return { subject, html, text };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const expected = Deno.env.get('ORDER_WEBHOOK_SECRET') ?? '';
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const to = Deno.env.get('ORDER_EMAIL_TO') ?? '';
  const from = Deno.env.get('ORDER_EMAIL_FROM') || DEFAULT_FROM;

  // Refuse to run half-configured. A function that quietly does nothing is
  // the same silence this was written to end.
  if (!expected || !apiKey || !to) {
    console.error('[notify-order] missing secrets:', {
      ORDER_WEBHOOK_SECRET: !!expected, RESEND_API_KEY: !!apiKey, ORDER_EMAIL_TO: !!to,
    });
    return new Response('Not configured', { status: 500 });
  }

  const given = req.headers.get('x-notify-secret') ?? '';
  if (!sameSecret(given, expected)) {
    // Deployed with --no-verify-jwt, so this header is the only thing between
    // the shop's inbox and anyone who learns the URL.
    return new Response('Forbidden', { status: 403 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return new Response('Bad payload', { status: 400 });
  }

  const record = payload.record as Record<string, unknown> | undefined;
  if (payload.type !== 'INSERT' || !record?.reference) {
    // Updates fire this webhook too if it is ever configured for them; a
    // status change is not a new order and should not mail anybody.
    return new Response('Ignored', { status: 200 });
  }

  const { subject, html, text } = emailBody(record);

  const res = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: to.split(',').map((s) => s.trim()).filter(Boolean),
      subject,
      html,
      text,
      // Replying to the notification writes to the customer, which is what
      // the shop wants to do next anyway.
      reply_to: String(record.customer_email ?? ''),
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    // Loud, and in the logs: an order that arrived but could not be announced
    // is exactly the case somebody has to find out about.
    console.error('[notify-order] Resend refused:', res.status, detail.slice(0, 500));
    return new Response('Mail not sent', { status: 502 });
  }

  console.log('[notify-order] sent for', record.reference);
  return new Response('OK', { status: 200 });
});

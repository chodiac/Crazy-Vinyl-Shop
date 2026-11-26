/* ==========================================================================
   Public site configuration.

   Both values are PUBLIC by design, and they are the same pair already
   committed in admin/config.js. The anon key names the project; it grants
   nothing. Every table is behind row level security, and the one thing the
   anonymous role may do here is call place_order() — a function that
   validates an order and writes it. It cannot read the orders table, or any
   other.

   The service-role key must never appear in this folder, in admin/, or in any
   committed file. It belongs only in GitHub Actions secrets.

   Deliberately duplicated rather than imported from admin/config.js: the
   public site must not depend on a file inside the admin panel, which is
   excluded from the sitemap and could be removed without the shop noticing.

   Leave either value empty and the checkout refuses to pretend — it tells the
   customer to phone instead of printing a receipt for an order nobody got.
   ========================================================================== */

export const SUPABASE_URL = 'https://vydkiarqaphuamuzybhe.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5ZGtpYXJxYXBodWFtdXp5YmhlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE1Njk4OTAsImV4cCI6MjEwNzE0NTg5MH0.rwB1NBderyn0b19XAkhaSGmy2GwtbB78oVzaTahLkFE';

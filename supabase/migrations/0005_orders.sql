-- ===========================================================================
-- Crazy Vinyl Shop — orders
--
-- Run after 0004_delete_via_publish.sql. Idempotent: safe to run again.
--
-- The problem this solves: the website is static files on GitHub Pages, so
-- there is no server of ours to receive a form. Until now `submitOrder` in
-- assets/js/checkout.js wrote the order into the customer's own localStorage
-- and told them it had been received. It had not. Nobody at the shop ever saw
-- it.
--
-- The old WordPress shop posts the same form to admin-ajax.php and PHP catches
-- it. This is the same idea with the server we already have.
--
-- HOW THE TABLE IS REACHED
--
-- Not directly. `anon` gets no privilege on public.orders at all — not select,
-- not insert. The only way in is place_order(), a SECURITY DEFINER function
-- that validates the payload and writes the row itself. So a visitor can
-- leave an order and cannot read anybody's, cannot change one, and cannot
-- learn that the table exists.
--
-- WHAT IS NOT CHECKED, AND WHY THAT IS ALRIGHT
--
-- Prices arrive from the browser and nothing here can verify them: the
-- catalogue lives in data/products.json, not in this database. An order is a
-- narudžbenica — a request the shop confirms by phone or e-mail before
-- anything ships, exactly as on the old site — so a tampered price buys
-- nobody anything. The admin sees the submitted figures and the recomputed
-- subtotal side by side.
-- ===========================================================================

create table if not exists public.orders (
  id                bigint generated always as identity primary key,
  reference         text not null unique,
  created_at        timestamptz not null default now(),

  status            text not null default 'new'
                    check (status in ('new', 'confirmed', 'shipped',
                                      'delivered', 'cancelled')),

  customer_name     text not null,
  customer_email    text not null,
  customer_phone    text not null,
  customer_country  text not null,
  customer_city     text not null,
  customer_address  text not null,
  customer_note     text not null default '',

  payment_method    text,
  delivery          jsonb not null default '{}'::jsonb,
  items             jsonb not null,

  -- `subtotal` is recomputed here from the submitted lines; `claimed_total`
  -- is whatever the browser said. Equal in every honest order.
  subtotal          numeric(12, 2) not null default 0,
  claimed_total     numeric(12, 2),
  currency          text not null default 'RSD',

  admin_note        text not null default '',
  handled_at        timestamptz,
  handled_by        uuid references auth.users (id) on delete set null
);

comment on table public.orders is
  'Orders from the public website. Written only by place_order(); visitors have no privilege here.';

create index if not exists orders_recent_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status, created_at desc);
create index if not exists orders_email_idx  on public.orders (customer_email, created_at desc);

-- ------------------------------------------------------------- placing one

create or replace function public.place_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text := btrim(coalesce(p_order ->> 'name', ''));
  v_email   text := lower(btrim(coalesce(p_order ->> 'email', '')));
  v_phone   text := btrim(coalesce(p_order ->> 'phone', ''));
  v_country text := btrim(coalesce(p_order ->> 'country', ''));
  v_city    text := btrim(coalesce(p_order ->> 'city', ''));
  v_address text := btrim(coalesce(p_order ->> 'address', ''));
  v_note    text := btrim(coalesce(p_order ->> 'note', ''));
  v_items   jsonb := coalesce(p_order -> 'items', '[]'::jsonb);
  v_line    jsonb;
  v_qty     integer;
  v_price   numeric;
  v_sub     numeric := 0;
  v_ref     text;
  v_recent  integer;
begin
  -- A field no human can see and no browser fills in. A bot that fills every
  -- input gets a plausible reference and writes nothing, which wastes its
  -- time instead of ours.
  if coalesce(p_order ->> 'company_website', '') <> '' then
    return jsonb_build_object('ok', true, 'reference',
      'CVS-' || to_char(now(), 'YYMMDD') || '-' ||
      upper(substr(md5(random()::text), 1, 4)));
  end if;

  if length(v_name) < 3 or length(v_name) > 160 then
    raise exception 'Ime i prezime nisu ispravni.' using errcode = 'check_violation';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-zA-Z]{2,}$' or length(v_email) > 160 then
    raise exception 'E-mail adresa nije ispravna.' using errcode = 'check_violation';
  end if;
  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 8 or length(v_phone) > 40 then
    raise exception 'Telefon nije ispravan.' using errcode = 'check_violation';
  end if;
  if v_country = '' or length(v_country) > 80 then
    raise exception 'Država nije izabrana.' using errcode = 'check_violation';
  end if;
  if length(v_city) < 2 or length(v_city) > 120 then
    raise exception 'Grad nije ispravan.' using errcode = 'check_violation';
  end if;
  if length(v_address) < 5 or length(v_address) > 300 then
    raise exception 'Adresa nije ispravna.' using errcode = 'check_violation';
  end if;
  if length(v_note) > 2000 then
    raise exception 'Napomena je predugačka.' using errcode = 'check_violation';
  end if;

  if jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) = 0
     or jsonb_array_length(v_items) > 60 then
    raise exception 'Korpa nije ispravna.' using errcode = 'check_violation';
  end if;

  for v_line in select * from jsonb_array_elements(v_items) loop
    if coalesce(v_line ->> 'slug', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
      raise exception 'Neispravan proizvod u korpi.' using errcode = 'check_violation';
    end if;
    v_qty := coalesce((v_line ->> 'qty')::numeric, 0)::integer;
    v_price := coalesce((v_line ->> 'price')::numeric, 0);
    if v_qty < 1 or v_qty > 99 or v_price < 0 or v_price > 10000000 then
      raise exception 'Neispravna količina ili cena.' using errcode = 'check_violation';
    end if;
    v_sub := v_sub + (v_qty * v_price);
  end loop;

  -- A plain flood guard. Not security — it only costs a determined sender a
  -- second address — but it keeps a stuck submit button or a careless script
  -- from filling the table.
  select count(*) into v_recent
    from public.orders
   where customer_email = v_email
     and created_at > now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'Previše porudžbina sa iste adrese. Pozovite nas telefonom.'
      using errcode = 'check_violation';
  end if;

  -- The browser also makes a reference, for its own receipt. This is the one
  -- that is stored: the client must not get to choose a primary key.
  loop
    v_ref := 'CVS-' || to_char(now(), 'YYMMDD') || '-' ||
             upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
    exit when not exists (select 1 from public.orders where reference = v_ref);
  end loop;

  insert into public.orders (
    reference, customer_name, customer_email, customer_phone,
    customer_country, customer_city, customer_address, customer_note,
    payment_method, delivery, items, subtotal, claimed_total, currency)
  values (
    v_ref, v_name, v_email, v_phone,
    v_country, v_city, v_address, v_note,
    nullif(btrim(coalesce(p_order ->> 'paymentMethod', '')), ''),
    coalesce(p_order -> 'delivery', '{}'::jsonb),
    v_items, v_sub,
    nullif(p_order ->> 'total', '')::numeric,
    coalesce(nullif(btrim(coalesce(p_order ->> 'currency', '')), ''), 'RSD'));

  return jsonb_build_object('ok', true, 'reference', v_ref);
end;
$$;

-- ------------------------------------------------------- handling one

create or replace function public.set_order_status(p_id bigint,
                                                   p_status text,
                                                   p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Nije dozvoljeno.' using errcode = 'insufficient_privilege';
  end if;
  if p_status not in ('new', 'confirmed', 'shipped', 'delivered', 'cancelled') then
    raise exception 'Nepoznat status.' using errcode = 'check_violation';
  end if;

  update public.orders
     set status     = p_status,
         admin_note = coalesce(p_note, admin_note),
         handled_at = now(),
         handled_by = auth.uid()
   where id = p_id;
end;
$$;

-- =========================================================================
-- Privileges
--
-- The visitor is `anon`. It needs to reach the schema to call a function at
-- all, and it gets exactly one function and not a single table privilege.
-- 0001_cms.sql granted anon nothing anywhere; this is the one deliberate
-- exception, and it is an execute grant, not access to data.
-- =========================================================================

grant usage   on schema public to anon;
grant execute on function public.place_order(jsonb) to anon, authenticated;
grant execute on function public.set_order_status(bigint, text, text) to authenticated;

-- The panel reads and annotates orders; RLS below still requires an admin.
grant select, update on public.orders to authenticated;
grant select         on public.orders to service_role;

alter table public.orders enable row level security;

drop policy if exists orders_admin_select on public.orders;
create policy orders_admin_select on public.orders
  for select to authenticated using (public.is_admin());

drop policy if exists orders_admin_update on public.orders;
create policy orders_admin_update on public.orders
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- No insert policy and no insert grant, for anybody. Rows arrive through
-- place_order() or not at all.

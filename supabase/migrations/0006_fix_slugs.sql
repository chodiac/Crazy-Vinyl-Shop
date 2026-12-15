-- ===========================================================================
-- Crazy Vinyl Shop — three mistyped slugs
--
-- Run after 0005_orders.sql. Idempotent: safe to run again, and a no-op once
-- it has been applied.
--
-- WHY THIS EXISTS, AND WHY NOW
--
-- Three records came out of the import with typos in their address:
--
--   ohn-lee-hooker-blues-on-fire-vinil   -> john-...      (the J is missing)
--   smak-antologija-vinil1               -> smak-antologija-vinil
--   haustor-treci-svijet-vinill          -> haustor-treci-svijet-vinil
--
-- A slug is the product's public address: /proizvod/<slug>/. Changing one
-- after the shop opens means every share and every search result pointing at
-- the old address has to be redirected for as long as the shop exists. Before
-- it opens, with no links and nothing indexed, it is a rename and nothing
-- more. That window closes when the domain goes live, which is why this is
-- worth doing today and not worth doing next spring.
--
-- (.htaccess carries redirects for all three anyway, so even a link written
-- down from a preview keeps working. Belt and braces, not instead of this.)
--
-- WHAT MAKES THIS DELICATE
--
-- The slug is not just the address. public.product_images is keyed by slug
-- and it is what connects a record to its cover: rename the product and
-- forget the image row, and the record loses its sleeve with nothing in any
-- log to say why. product_versions keeps the edit history under the same key.
-- So all three move together, in one transaction, or none of them does.
--
-- Nothing here touches a price, a title or stock. Only the key.
-- ===========================================================================

begin;

create temporary table slug_fix (old text primary key, new text not null)
  on commit drop;

insert into slug_fix (old, new) values
  ('ohn-lee-hooker-blues-on-fire-vinil', 'john-lee-hooker-blues-on-fire-vinil'),
  ('smak-antologija-vinil1',             'smak-antologija-vinil'),
  ('haustor-treci-svijet-vinill',        'haustor-treci-svijet-vinil');

-- Refuse to run if a destination is already taken by a different record.
-- Renaming onto an existing slug would merge two products into one and the
-- loser would simply be gone.
do $$
declare clash text;
begin
  select string_agg(f.new, ', ') into clash
    from slug_fix f
    join public.products p on p.slug = f.new
   where not exists (select 1 from slug_fix g where g.old = p.slug);
  if clash is not null then
    raise exception 'Odredišni slug već postoji: %. Ništa nije promenjeno.', clash;
  end if;
end $$;

-- The product itself.
update public.products p
   set slug = f.new
  from slug_fix f
 where p.slug = f.old;

-- Its cover. Without this the record keeps its page and loses its sleeve.
update public.product_images i
   set slug = f.new
  from slug_fix f
 where i.slug = f.old;

-- Its edit history, so "restore an earlier version" still finds anything.
update public.product_versions v
   set slug = f.new
  from slug_fix f
 where v.slug = f.old;

-- Any record that points at one of these as a related title, in both the
-- draft and the published document. A dangling slug in `related` does not
-- break a build — the site simply stops showing that link — which is exactly
-- the kind of quiet loss worth preventing while the keys are in hand.
update public.products p
   set draft = jsonb_set(p.draft, '{related}', fixed.arr),
       published = case when p.published ? 'related'
                        then jsonb_set(p.published, '{related}', fixed.arr)
                        else p.published end
  from (
    select p2.slug as s,
           (select jsonb_agg(coalesce(f.new, e.value #>> '{}'))
              from jsonb_array_elements(p2.draft -> 'related') e
              left join slug_fix f on f.old = e.value #>> '{}') as arr
      from public.products p2
     where jsonb_typeof(p2.draft -> 'related') = 'array'
  ) fixed
 where p.slug = fixed.s
   and fixed.arr is not null
   and fixed.arr is distinct from (p.draft -> 'related');

commit;

-- What moved. Expect three rows, each with its new address.
select slug
  from public.products
 where slug in ('john-lee-hooker-blues-on-fire-vinil',
                'smak-antologija-vinil',
                'haustor-treci-svijet-vinil')
 order by slug;

# -*- coding: utf-8 -*-
"""Link and route audit for the generated site.

Walks every generated HTML file, collects internal links, and checks each one
resolves to a real file. Also verifies that every product in the catalogue has
a page and that every page references the shared assets.

    python tools/audit.py
"""

import json
import os
import re
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# admin/ is the CMS app, not a generated page: it has its own stylesheet and
# entry script, and nothing links to it from the site.
SKIP_DIRS = {'.git', 'tools', 'node_modules', '.claude', 'admin', 'supabase'}

HREF = re.compile(r'(?:href|src)="([^"]+)"')
EXTERNAL = re.compile(r'^(?:[a-z][a-z0-9+.-]*:|//|#)', re.I)


def is_internal(link):
    """Skip absolute URLs, mailto:, tel:, data: and pure fragments."""
    return bool(link) and not EXTERNAL.match(link)


def resolve(page_path, link):
    """Where a link points on disk.

    Pages link relatively (./assets, ../../proizvod), so a link only means
    something relative to the page that carries it — resolving everything
    against the site root silently matched nothing and made this audit pass
    while checking zero links.
    """
    clean = link.split('#')[0].split('?')[0]
    if not clean:
        return None
    if clean.startswith('/'):
        target = os.path.join(ROOT, clean.lstrip('/').replace('/', os.sep))
    else:
        target = os.path.normpath(
            os.path.join(os.path.dirname(page_path), clean.replace('/', os.sep)))
    return target


def resolves(page_path, link):
    """Mirror how a static host resolves a URL."""
    target = resolve(page_path, link)
    if target is None:
        return True  # same-page fragment or query only
    if os.path.commonpath([os.path.abspath(target), ROOT]) != ROOT:
        return False  # escaped the site root
    if os.path.isfile(target):
        return True
    if link.split('#')[0].split('?')[0].endswith('/') or os.path.isdir(target):
        return os.path.isfile(os.path.join(target, 'index.html'))
    return False


def catalogue_report(products):
    """What the catalogue itself is missing, title by title.

    The link audit above answers "does the site hold together". It does not
    answer "is there a price on everything we are selling", which is the
    question that matters on the day the doors open. A record with no price,
    or marked down with no sale price, is a page a customer cannot buy from
    and nothing in the build complains about it.

    This never fails the build. Every item here is editor's work in /admin —
    218 of the 220 titles carry a cms- id, which means Supabase holds the live
    value and anything changed in data/products.json is overwritten on the
    next publish. So this prints a worklist, not an error.
    """
    try:
        images = json.load(open(os.path.join(ROOT, 'data', 'images.json'), encoding='utf-8'))
    except (OSError, ValueError):
        images = {}

    def name(p):
        label = ' – '.join(x for x in (p.get('artist'), p.get('title')) if x)
        return f"{label or '(bez naziva)'}  [{p['slug']}]"

    def has(p, k):
        return str(p.get(k) or '').strip() not in ('', '0')

    year_like = re.compile(r'^(19|20)\d\d$')
    lp_like = re.compile(r'^\d*x?lp$')

    def is_lp(p):
        return any(lp_like.match(t.strip().lower())
                   for t in str(p.get('format') or '').split(','))

    checks = [
        ('bez cene', lambda p: not has(p, 'price')),
        ('na akciji bez akcijske cene',
         lambda p: p.get('onSale') and not has(p, 'salePrice')),
        ('bez godine', lambda p: not has(p, 'year')),
        # Only worth asking when a manifest exists at all. A local build has
        # no covers — they live in Supabase and arrive with content.py pull —
        # so without this guard every title reads as missing its sleeve and
        # the one that genuinely is gets lost in the list.
        ('bez omota', lambda p: bool(images) and p['slug'] not in images),
        ('zanr je godina',
         lambda p: any(year_like.match(g.strip())
                       for g in str(p.get('genre') or '').split(','))),
        ('format je samo "Vinyl"',
         lambda p: str(p.get('format') or '').strip().lower() == 'vinyl'),
        ('LP van kategorije ploce',
         lambda p: is_lp(p) and str(p.get('category') or '').strip().lower() != 'ploce'),
        ('bez izvodjaca ili naslova',
         lambda p: not has(p, 'artist') or not has(p, 'title')),
    ]

    print('\n--- katalog: za doradu u /admin ---')
    clean = True
    for label, bad in checks:
        hits = [p for p in products if bad(p)]
        if not hits:
            continue
        clean = False
        print(f'{len(hits):>4}  {label}')
        for p in hits[:12]:
            print(f'        {name(p)}')
        if len(hits) > 12:
            print(f'        ... i još {len(hits) - 12}')
    if clean:
        print('   nema primedbi')


def main():
    pages = []
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith('.')]
        for f in files:
            if f.endswith('.html'):
                pages.append(os.path.join(base, f))

    broken = Counter()
    checked = set()
    total_links = 0
    missing_assets = []

    for p in pages:
        html = open(p, encoding='utf-8').read()
        rel_page = os.path.relpath(p, ROOT).replace(os.sep, '/')
        for m in HREF.finditer(html):
            link = m.group(1)
            if not is_internal(link):
                continue
            total_links += 1
            key = (os.path.dirname(rel_page), link)
            if key in checked:
                continue
            checked.add(key)
            if not resolves(p, link):
                broken[f'{link}  (in {rel_page})'] += 1
        for asset in ('assets/css/base.css', 'assets/js/main.js'):
            if asset not in html:
                missing_assets.append((rel_page, asset))

    products = json.load(open(os.path.join(ROOT, 'data', 'products.json'), encoding='utf-8'))
    # Hidden products are supposed to have neither a page nor an index row.
    # They stay in products.json so they can be shown again without being
    # re-imported, so the checks below have to skip them rather than report
    # the absence they are asking for.
    hidden = {p['slug'] for p in products if p.get('hidden')}
    products = [p for p in products if p['slug'] not in hidden]
    missing_pages = [
        p['slug'] for p in products
        if not os.path.isfile(os.path.join(ROOT, 'proizvod', p['slug'], 'index.html'))
    ]

    index = json.load(open(os.path.join(ROOT, 'data', 'index.json'), encoding='utf-8'))
    slug_i = index['fields'].index('slug')
    index_slugs = {r[slug_i] for r in index['rows']}
    data_slugs = {p['slug'] for p in products}

    print(f'html pages            : {len(pages)}')
    print(f'internal links seen   : {total_links} ({len(checked)} unique)')
    print(f'broken links          : {len(broken)}')
    for b in list(broken)[:20]:
        print(f'   ! {b}')
    print(f'products missing page : {len(missing_pages)}')
    for s in missing_pages[:10]:
        print(f'   ! {s}')
    print(f'index vs data mismatch: {len(index_slugs ^ data_slugs)}')
    print(f'pages missing assets  : {len(missing_assets)}')
    for pg, a in missing_assets[:10]:
        print(f'   ! {pg} -> {a}')

    catalogue_report(products)

    ok = not broken and not missing_pages and not missing_assets and index_slugs == data_slugs
    print('\nAUDIT:', 'PASS' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())

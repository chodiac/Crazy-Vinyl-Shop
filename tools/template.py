# -*- coding: utf-8 -*-
"""Shared markup for every generated page.

Keeping the chrome in one place means the header, menu, search, cart drawer and
footer are identical across all routes, and the only thing a page supplies is
its own <main>.
"""

import html
import json

SITE_URL = 'https://crazyvinylshop.com'
GSAP = 'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5'
THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0'

# Runs before first paint so CSS and JS agree on theme and motion.
# Motion is on by default at the shop's request, so the operating system's
# reduced-motion setting no longer switches it off on its own; the footer
# switch and `?motion=0` do, and that choice is remembered.
BOOT_SCRIPT = (
    '<script>(function(){var d=document.documentElement;'
    "d.classList.remove('no-js');"
    # theme first, so the page never paints in the wrong one
    "var t='dark';try{var v=localStorage.getItem('cvs.theme');"
    "if(v==='light'||v==='dark')t=v;}catch(e){}"
    "d.setAttribute('data-theme',t);"
    # motion is on by default; only an explicit choice switches it off
    "var m=null;try{m=localStorage.getItem('cvs.motion');}catch(e){}"
    "if(/[?&]motion=(1|force)/.test(location.search))m='full';"
    "else if(/[?&]motion=0/.test(location.search))m='reduced';"
    "if(m==='reduced')d.classList.add('rm');})();</script>"
)

# Logo slots. Set from build.py when a file is actually present in images/;
# until then both fall back to type, the same way product art does.
LOGO = None
LABEL_LOGO = None
WORDMARK = None

# Fingerprint of the CSS and JS, appended to their URLs. A static host serves
# assets with a cache lifetime and their names never change, so without this a
# visitor who has been on the site before keeps their old stylesheet after a
# publish and reports the changes as missing.
ASSET_VER = ''


def set_asset_version(version):
    global ASSET_VER
    ASSET_VER = version


JS_MODULES = []


def set_js_modules(names):
    global JS_MODULES
    JS_MODULES = list(names)


def import_map(ver):
    """Version every module, not just the entry - and name three.js.

    A query on a module's URL is not inherited by the static imports inside
    it: main.js?v=… would load fresh and then pull ui.js, motion.js and the
    rest through their bare names, straight from whatever the browser had
    cached. An import map is matched against resolved URLs, so it reaches
    every module however it was reached.

    three.js belongs in this same map rather than one of its own: a document
    may carry only one import map, and a second is ignored, so the fan's
    loader would fail to resolve "three" exactly as it did before this.

    It is named on every page, not only the home page. Naming costs nothing -
    an import map is a lookup table, not a fetch - and the alternative is a
    map whose contents vary by page, which is how a cached map on one page
    comes to be wrong on another.
    """
    if not ver or not JS_MODULES:
        return ''
    rows = [f'    "__ROOT__/assets/js/{n}": "__ROOT__/assets/js/{n}{ver}"'
            for n in JS_MODULES]
    rows.append(f'    "three": "{THREE_CDN}/build/three.module.js"')
    rows.append(f'    "three/addons/": "{THREE_CDN}/examples/jsm/"'
                .replace('"three/addons/":', '"three/addons/":'))
    return ('<script type="importmap">\n{\n  "imports": {\n'
            + ',\n'.join(rows) + '\n  }\n}\n</script>\n')


def set_logos(logo, label_logo, wordmark=None):
    global LOGO, LABEL_LOGO, WORDMARK
    LOGO, LABEL_LOGO, WORDMARK = logo, label_logo, wordmark


# The one og:image for the whole site, drawn by build.py. None means no
# og:image tag at all, which is what every page carried until now.
SHARE_CARD = None


def set_share_card(path):
    global SHARE_CARD
    SHARE_CARD = path


def e(value):
    """Escape for text and attribute contexts."""
    return html.escape('' if value is None else str(value), quote=True)


def vinyl(label='CVS', spin=True, speed=1.0, klass=''):
    """A CSS-drawn record.

    The label and the pressing seam live *inside* the rotating layer. They have
    to: concentric grooves look identical at every angle, so if nothing
    asymmetric turns with the record it reads as frozen no matter how correctly
    the rotation engine is running.
    """
    spin_attr = f' data-spin data-speed="{speed}"' if spin else ' data-spin="off"'
    if LABEL_LOGO:
        label_inner = f'<img class="vinyl__logo" src="{e(LABEL_LOGO)}" alt="">'
    elif label:
        label_inner = f'<span class="vinyl__labeltype">{e(label)}</span>'
    else:
        label_inner = ''
    return f'''<div class="vinyl {klass}" aria-hidden="true">
        <div class="vinyl__spin"{spin_attr}>
          <div class="vinyl__label">{label_inner}</div>
        </div>
        <span class="vinyl__hole"></span>
      </div>'''


def marquee(items, klass='', reverse=False, speed='42s'):
    group = ''.join(
        f'<span class="marquee__item">{e(t)}</span><span class="marquee__dot"></span>' for t in items
    )
    rev = ' marquee--reverse' if reverse else ''
    return f'''<div class="marquee{rev} {klass}" style="--speed:{speed}" aria-hidden="true">
      <div class="marquee__track">
        <div class="marquee__group">{group}</div>
        <div class="marquee__group">{group}</div>
      </div>
    </div>'''


def cms(key):
    """Marks the element that renders a CMS field.

    The admin preview loads a real published page in an iframe and swaps these
    nodes for the draft values, so a draft can be seen in the actual layout
    without waiting for a rebuild. On the public site the attribute is inert.
    """
    return f' data-cms="{e(key)}"' if key else ''


def eyebrow(text, paper=False, key=''):
    return f'<p class="eyebrow{" eyebrow--paper" if paper else ""}"{cms(key)}>{e(text)}</p>'


def crumbs(items):
    """items: list of (label, href|None)."""
    lis = []
    for label, href in items:
        inner = f'<a href="{e(href)}">{e(label)}</a>' if href else f'<span>{e(label)}</span>'
        lis.append(f'<li>{inner}</li>')
    return f'<nav aria-label="Putanja"><ol class="crumbs">{"".join(lis)}</ol></nav>'


def folio(items, trail=None):
    """The running head every page under the home page shares.

    The hero opens with a line of small capitals - the street, the town, how
    many titles are in the shop - ruled off from what follows. It reads like
    the folio line across the top of a magazine page, and it is the strongest
    thing the new home page has that the rest of the site did not: every
    other page opened straight onto a breadcrumb and a headline, which is a
    web page, not an issue of something.

    So the same line runs on every page: the path on the left, where the page
    is, and on the right whatever that page can say about itself in three
    words - how many records, which step of the checkout, the town. Pages
    that have nothing to say still get the rule, because the rule is what
    makes the pages look like each other.

    items: short strings, already escaped, or () for none.
    trail: a breadcrumb list for crumbs(), or None.
    """
    left = crumbs(trail) if trail else ''
    right = ''
    if items:
        right = ('<p class="folio__meta">'
                 + ''.join(f'<span>{x}</span>' for x in items)
                 + '</p>')
    if not left and not right:
        return ''
    return f'<div class="folio">{left}{right}</div>'


def tally(n, word):
    """`<b>220</b> naslova` - the number loud, the noun quiet.

    Same shape as the hero's count, so the two read as the same fact in two
    places rather than as two different facts.
    """
    return f'<b>{n}</b> {e(word)}' 


# ---------------------------------------------------------------------------
# chrome
# ---------------------------------------------------------------------------

def header(site, categories):
    if LOGO:
        wordmark = f'<img class="wordmark__logo" src="{e(LOGO)}" alt="Crazy Vinyl Shop">'
    else:
        wordmark = ('<span class="wordmark__disc" aria-hidden="true"></span>'
                    '<span class="wordmark__type"><span>Crazy</span><span>Vinyl</span>'
                    '<span>Shop</span></span>')
    nav_cats = ''.join(
        f'<a href="{e(c["href"])}">{e(c.get("label") or c["slug"])}</a>'
        for c in categories
    )
    return f'''<header class="header">
  <div class="header__inner">
    <a class="wordmark" href="/" aria-label="Crazy Vinyl Shop, početna">
      {wordmark}
    </a>
    <!-- The four ways in on a wide screen; a phone gets the burger and the
         same list in the sheet. -->
    <nav class="nav" aria-label="Glavni meni">
      <div class="nav__drop">
        <a class="nav__link nav__link--drop" href="/proizvodi/" aria-haspopup="true">Proizvodi<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></a>
        <div class="nav__menu">
          {nav_cats}
          <a class="nav__menu-all" href="/proizvodi/">Ceo katalog</a>
        </div>
      </div>
      <a class="nav__link nav__link--accent" href="/rasprodaja/">Rasprodaja</a>
      <a class="nav__link" href="/kontakt/#tattoo">Tattoo</a>
      <a class="nav__link" href="/kontakt/">Kontakt</a>
    </nav>
    <div class="header__tools">
      <button type="button" class="icon-btn theme-btn" data-theme-toggle aria-label="Prebaci na svetlu temu">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.25"/>
          <path class="theme-btn__half" d="M10 2.75a7.25 7.25 0 0 0 0 14.5z"/>
        </svg>
      </button>
      <button type="button" class="icon-btn" id="searchTrigger" aria-expanded="false" aria-controls="searchOverlay">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.75"/><path d="M12.8 12.8L17 17"/></svg>
        <span class="icon-btn__label">Pretraga</span>
      </button>
      <button type="button" class="icon-btn cart-btn" aria-expanded="false" aria-controls="cartDrawer" aria-label="Korpa, prazna">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h14l-1.2 10.2a1.5 1.5 0 01-1.5 1.3H5.7a1.5 1.5 0 01-1.5-1.3L3 5.5z"/><path d="M7 5.5V4a3 3 0 016 0v1.5"/></svg>
        <span class="icon-btn__label">Korpa</span>
        <span class="cart-btn__count" aria-hidden="true">0</span>
      </button>
      <button type="button" class="icon-btn burger" id="burger" aria-expanded="false" aria-controls="mobileMenu" aria-label="Meni">
        <span class="burger__bars" aria-hidden="true"><span></span><span></span><span></span></span>
      </button>
    </div>
  </div>
</header>'''


def mobile_menu(site, categories, counts):
    items = []
    for cat in categories:
        n = counts.get(cat['slug'], 0)
        items.append(f'''<li class="mobile-menu__item">
        <a class="mobile-menu__link" href="{e(cat['href'])}" data-close-menu>
          <span>{e(cat.get('label') or cat['slug'])}</span>
          <span class="mobile-menu__code">{e(cat['code'])} · {n}</span>
        </a></li>''')
    items.append('''<li class="mobile-menu__item">
        <a class="mobile-menu__link" href="/rasprodaja/" data-close-menu>
          <span class="text-terra">Rasprodaja</span><span class="mobile-menu__code">SALE</span>
        </a></li>''')
    items.append('''<li class="mobile-menu__item">
        <a class="mobile-menu__link" href="/kontakt/#tattoo" data-close-menu>
          <span>Tattoo</span><span class="mobile-menu__code">SICARIO</span>
        </a></li>''')
    items.append('''<li class="mobile-menu__item">
        <a class="mobile-menu__link" href="/kontakt/" data-close-menu>
          <span>Kontakt</span><span class="mobile-menu__code">INFO</span>
        </a></li>''')

    return f'''<div class="mobile-menu" id="mobileMenu" role="dialog" aria-modal="true" aria-label="Meni" tabindex="-1">
  <div></div>
  <div class="mobile-menu__body">
    <ul class="mobile-menu__list">{''.join(items)}</ul>
  </div>
  <div class="mobile-menu__foot">
    <a class="link-cat" href="/proizvodi/" data-close-menu>Ceo katalog</a>
    <a class="link-cat" href="/korpa/" data-close-menu>Korpa</a>
    <button type="button" class="link-cat" data-theme-toggle data-theme-label>Svetla tema</button>
    <span class="t-meta text-dim">{e(site['store']['city'])} · {e(site['brand']['country'])}</span>
  </div>
</div>'''


def search_overlay(genres):
    chips = ''.join(
        f'<a class="search__chip" href="/proizvodi/?genre={e(g)}">{e(g)}</a>' for g in genres
    )
    return f'''<div class="search" id="searchOverlay" role="dialog" aria-modal="true" aria-label="Pretraga kataloga" tabindex="-1">
  <div class="search__head">
    <div class="wrap">
      <div class="search__row">
        <label class="sr-only" for="searchInput">Pretraži kolekciju</label>
        <input class="search__input" id="searchInput" type="search" autocomplete="off"
               placeholder="Pretraži kolekciju" aria-describedby="searchCount">
        <button type="button" class="search__close" data-close-search aria-label="Zatvori pretragu">ESC</button>
      </div>
      <div class="search__hint" id="searchHint">
        <span class="t-meta text-dim">npr.</span>
        {chips}
      </div>
    </div>
  </div>
  <div class="search__body">
    <div class="wrap">
      <p class="search__count" id="searchCount" role="status" aria-live="polite"></p>
      <div class="search__results" id="searchResults"></div>
    </div>
  </div>
</div>'''


CART_DRAWER = '''<div class="scrim" id="scrim"></div>
<aside class="drawer" id="cartDrawer" role="dialog" aria-modal="true" aria-label="Korpa" tabindex="-1">
  <div class="drawer__head">
    <h2 class="drawer__title">Korpa</h2>
    <button type="button" class="search__close" data-close-cart aria-label="Zatvori korpu">Zatvori</button>
  </div>
  <div class="drawer__body" id="cartDrawerBody"></div>
  <div class="drawer__foot" id="cartDrawerFoot"></div>
</aside>'''


def footer(site, categories, counts):
    cats = ''.join(
        f'<li><a href="{e(c["href"])}">{e(c.get("label") or c.get("slug") or "")} <span class="text-dim">({counts.get(c["slug"], 0)})</span></a></li>'
        for c in categories
    )
    socials = ''.join(
        f'<li><a href="{e(s["url"])}" target="_blank" rel="noopener">{e(s["label"])}</a></li>'
        for s in site['social']
    )
    hours = site['store'].get('hours') or []
    store = site['store']
    tattoo = site['tattoo']

    # Every one of these is read with .get(), and the line is only drawn from
    # the parts that are there.
    #
    # data/site.json is the base, not the truth: content.py pull replaces the
    # whole file with whatever the CMS has published, and a document written
    # before a key existed simply does not have it. Reading site['brand']
    # ['companyId'] directly put a KeyError between a push and a deployed
    # site - the build passed on this machine, where the file has the key,
    # and died in CI, where the CMS had handed over one that did not.
    #
    # Nothing in the chrome is worth failing a build over.
    brand = site.get('brand', {})
    reg = ' · '.join(x for x in (
        brand.get('legalEntity'),
        f'MB {brand["companyId"]}' if brand.get('companyId') else '',
        f'PIB {brand["taxId"]}' if brand.get('taxId') else '',
    ) if x)
    registration = f'<p class="footer__reg">{e(reg)}</p>' if reg else ''

    return f'''<footer class="footer">
  <div class="footer__disc" data-parallax="40">{vinyl(label='CVS', speed=0.55)}</div>
  <div class="wrap footer__inner">
    <div class="footer__cols">
      <!-- Mreže used to be a column of its own. Five columns is one more than
           fits on most screens, so it wrapped onto a second row and sat there
           alone with three columns of empty footer beside it. It belongs here
           anyway: this column is how you reach the shop, and an Instagram
           account is one of the ways. -->
      <div>
        <h2 class="footer__col-title">Radnja</h2>
        <ul class="footer__list">
          <li><span>{e(store['street'])}</span></li>
          <li><span>{e(store['city'])}, {e(site['brand']['country'])}</span></li>
          <li><a href="tel:{e(store['phoneHref'])}">{e(store['phone'])}</a></li>
          <li><a href="mailto:{e(store['email'])}">{e(store['email'])}</a></li>
        </ul>
        <h2 class="footer__col-title footer__col-title--sub">Mreže</h2>
        <ul class="footer__list">{socials}
        </ul>
      </div>
      <div>
        <h2 class="footer__col-title">Katalog</h2>
        <ul class="footer__list">{cats}
          <li><a href="/proizvodi/">Svi proizvodi</a></li>
          <li><a href="/rasprodaja/">Rasprodaja</a></li>
        </ul>
      </div>
      <div>
        <h2 class="footer__col-title">Radno vreme</h2>
        <ul class="footer__list">
          {''.join(f'<li><span>{e(h["day"][:3])} - {e(h["time"])}</span></li>' for h in hours)}
        </ul>
      </div>
      <div>
        <h2 class="footer__col-title">Tattoo</h2>
        <ul class="footer__list">
          <li><span>{e(tattoo['name'])}</span></li>
          <li><a href="tel:{e(tattoo['phoneHref'])}">{e(tattoo['phone'])}</a></li>
          <li><a href="mailto:{e(tattoo['email'])}">{e(tattoo['email'])}</a></li>
          <li><a href="/kontakt/">Kontakt &amp; Tattoo</a></li>
        </ul>
      </div>
    </div>
    <!-- The registration line used to hang off the copyright with a <br>, so
         the three items of this row were a two-line block and two one-liners
         trying to sit level with it. On its own row underneath, the row above
         is three things on one line and the long line of mono caps is a
         footnote, which is what it is. Politika privatnosti joins it: a
         privacy policy was never a social network. -->
    {registration}
    <div class="footer__bottom">
      <p class="footer__legal">{e(site['brand']['copyright'])}</p>
      <p class="footer__legal">
        <button type="button" class="footer__pref" data-motion-toggle>Animacije</button>
        <span class="footer__sep" aria-hidden="true">·</span>
        <a href="/politika-privatnosti/">Politika privatnosti</a>
      </p>
      <p class="footer__legal">Powered by <a href="{e(site['brand']['poweredBy']['url'])}" target="_blank" rel="noopener">{e(site['brand']['poweredBy']['label'])}</a></p>
    </div>
  </div>
</footer>'''


# ---------------------------------------------------------------------------
# page shell
# ---------------------------------------------------------------------------

def share_tags():
    """og:image, absolute, or nothing.

    A scraper will not resolve a relative og:image, and the path rewriter
    turns root-relative links into ../.. hops per page depth - so this is one
    of the few places that has to carry the full domain.
    """
    if not SHARE_CARD:
        return ''
    card = e(SITE_URL + SHARE_CARD)
    return '\n'.join([
        f'<meta property="og:image" content="{card}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta property="og:image:alt" content="Crazy Vinyl Shop">',
        f'<meta name="twitter:image" content="{card}">',
    ])


def page(*, title, description, path, body, site, categories, counts, genres,
         page_kind='', body_class='', jsonld=None, og_type='website'):
    canonical = f'{SITE_URL}{path}'
    ver = f'?v={ASSET_VER}' if ASSET_VER else ''
    ld = ''
    if jsonld:
        ld = f'<script type="application/ld+json">{json.dumps(jsonld, ensure_ascii=False)}</script>'

    return f'''<!doctype html>
<html lang="sr-Latn-RS" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
<link rel="canonical" href="{e(canonical)}">
<meta name="theme-color" content="#0e0e10">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/favicon.svg">
<meta property="og:type" content="{e(og_type)}">
<meta property="og:site_name" content="Crazy Vinyl Shop">
<meta property="og:locale" content="sr_RS">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{e(canonical)}">
<meta name="twitter:card" content="summary_large_image">
{share_tags()}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
{import_map(ver)}{BOOT_SCRIPT}
<link rel="stylesheet" href="/assets/css/base.css{ver}">
<link rel="stylesheet" href="/assets/css/components.css{ver}">
<link rel="stylesheet" href="/assets/css/pages.css{ver}">
{ld}
</head>
<body data-page="{e(page_kind)}" class="{e(body_class)}">
<a class="skip-link" href="#main">Preskoči na sadržaj</a>
<div class="room" aria-hidden="true"></div>
{header(site, categories)}
{mobile_menu(site, categories, counts)}
{search_overlay(genres)}
{CART_DRAWER}
<main id="main">
{body}
</main>
{footer(site, categories, counts)}
<script src="{GSAP}/gsap.min.js" defer></script>
<script src="{GSAP}/ScrollTrigger.min.js" defer></script>
<script type="module" src="/assets/js/main.js{ver}"></script>
</body>
</html>
'''

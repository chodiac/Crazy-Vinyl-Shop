# Lansiranje — šta je spremno, a šta ostaje

Stanje na dan 2. decembra 2026. Sajt je statičan: 233 HTML strane, 220 naslova,
0 pokvarenih linkova. Nema tajnih ključeva u browser kodu i ništa ne glumi
uspešno plaćanje.

## 1. Kako sajt stiže na server

Svaki `push` na `main` i svako objavljivanje iz `/admin` pokreće GitHub Action.
Posle builda i audita Action pakuje `_bundle` — to je ceo sajt i ništa drugo
(bez `tools/`, `supabase/`, `docs/`, `.git`).

1. GitHub → **Actions** → poslednji uspešan run → sekcija **Artifacts**
2. Skini **crazy-vinyl-shop-site**
3. Raspakuj sadržaj u document root (`public_html` ili šta hosting zove)

`.htaccess` ide zajedno sa ostalim fajlovima. On podešava našu 404 stranu,
gasi listanje direktorijuma, forsira https bez `www`, uključuje kompresiju i
postavlja koliko dugo browser sme da drži koji fajl. Ako je server nginx, taj
fajl se prosto ignoriše i ništa se ne lomi.

GitHub Pages ostaje uključen i servira isti bundle — zgodno za proveru pre
nego što domen pređe.

## 2. Domen

Ceo sajt je građen za **https://crazyvinylshop.rs** (bez `www`). To stoji u
`canonical` tagu svake strane, u `sitemap.xml`, u `robots.txt` i u og linkovima.

Ako domen na kraju bude drugačiji, javi — menja se jedna linija
(`SITE_URL` u `tools/template.py`) i sajt se prebilduje.

Za druga: A zapis na IP servera, i `www` kao CNAME na goli domen. Potreban je
SSL sertifikat (Let's Encrypt kroz cPanel je dovoljan) — bez njega `.htaccess`
pravilo za https vrti redirekciju u krug.

## 3. Posle prebacivanja — pet provera

- [ ] `https://crazyvinylshop.rs` se otvara i ima katanac
- [ ] `https://www.crazyvinylshop.rs` prebacuje na goli domen
- [ ] izmišljena adresa (`/nema-ovoga/`) daje našu 404 stranu, ne hosting
- [ ] `/admin` se otvara i prijava radi
- [ ] jedna probna porudžbina stigne tamo gde treba (vidi tačku 5)

## 4. Katalog — posao u `/admin`

### Prvo: količina na lageru

Polje **Količina na lageru** u adminu je od sada glavno. Kada je upisana, ona
odlučuje: 0 znači rasprodato bez obzira na kvačicu „Na stanju", a korpa ne
dozvoljava da se naruči više primeraka nego što ih zaista ima. Kada je polje
prazno, radi kvačica kao i do sada.

Za polovne ploče to praktično znači **1** na skoro svemu. Nije upisano nigde
jer `available: true` kaže da radnja ima ploču, ne da ima tačno jednu — to je
podatak koji samo ti znaš. Dok se ne upiše, sve radi kao do sada.

Ovo je obavezno pre plaćanja karticom: dok se naplaćuje pouzećem, dupla
prodaja je telefonski poziv; čim se naplati kartica, postaje povraćaj novca.

### Drugo: ispravljene adrese tri ploče

Tri sluga su imala greške u kucanju i ispravljeni su (John Lee Hooker je
ostao bez J, Smak je imao višak jedinice, Haustor duplo l). Sajt i stare
adrese preusmerava, tako da ništa ne može da pukne.

U Supabaseu i dalje stoje stari slugovi dok ne pokreneš
`supabase/migrations/0006_fix_slugs.sql` u SQL editoru. **Nije hitno** —
`tools/content.py` prevodi sva tri u hodu, pa i omoti i izmene stižu kako
treba i bez migracije. Migracija je čišćenje, ne uslov.

### Ostalo

Ovo ne mogu da popravim iz koda. Od 220 naslova, 218 nosi `cms-` id, što znači
da Supabase drži pravu vrednost — sve što bih promenio u `data/products.json`
bude pregaženo pri sledećem objavljivanju.

Komanda `python tools/audit.py` ispisuje ovu listu u svakom trenutku, tako da
je možeš ponovo proveriti kad završiš.

**Blokira prodaju**

- **7 ploča bez cene** — Azra *Ravno do dna*, Delta Blues Gang *Going Down
  South*, The Committee *Memorandum Occultus*, Pixies *Bossanova*, Flotsam and
  Jetsam *Doomsday for the Deceiver*, Mötley Crüe *Girls, Girls, Girls*, Tool
  *Ænima*. Na stranici piše „Upit".
- **4 ploče označene kao sniženje bez akcijske cene** — Black Sabbath *Master
  Of Reality*, Cardinal Point *Man Or Island*, John Lee Hooker *Blues On Fire*,
  Korn *Requiem Mass*. Sniženje trenutno ne radi ništa: na sajtu piše da
  rasprodaje nema.
- **1 ploča bez omota** — Danzig *III: How The Gods Kill*.

**Podaci koji kvare filtriranje**

- **10 LP-ja u kategoriji „Ostalo"** umesto „Ploče" — Divlje Jagode, Love
  Hunters, Bathory, Cannibal Corpse, Sam Cooke, John Mayall, Riot, Tool
  *Ænima*, Toto, Cavalera. Kad se prebace, biće 220/0.
- **8 ploča bez godine** — Tool *Opiate*, Chet Baker, Mastodon, Larmes de
  Heros, Sortilege i tri Pungent Stench-a.
- **Chet Baker** *I Get Chet* ima „2020" upisano kao žanr.
- **2 ploče sa formatom samo „Vinyl"** — Black Sabbath *Sabbath Bloody
  Sabbath*, Vio-Lence *Let The World Burn*. Ostale imaju pun Discogs zapis
  („LP, Album, Reissue"), pa ove dve ispadaju iz filtera po formatu.

**Tri slug-a su pogrešno otkucana** — `ohn-lee-hooker-...` (fali J),
`smak-antologija-vinil1`, `haustor-treci-svijet-vinill`. **Namerno ih nisam
dirao:** Supabase tabela `product_images` vezuje omot za slug, pa bi
preimenovanje ostavilo ploču bez slike. Ako ih menjaš, omot mora da se
prekači u istom koraku.

## 5. Podaci o radnji i porudžbine

- **Radno vreme pon–pet piše „12AM – 9PM"** — to je ponoć. Treba 12PM.
- **Opis radnje obećava „Plaćanje pouzećem ili karticom"**, a plaćanje
  karticom nije aktivno. Napomena na blagajni to već kaže ispravno, ali opis
  ide u Google rezultat i u svaki share.
- **Diskovi, Majice i Šolje imaju 0 artikala**, a stoje u meniju i u podnožju.
  Odluči da li ostaju kao najava ili se sklanjaju do lansiranja — javi šta, pa
  da uradim.
- **Pravno lice se pominje samo u politici privatnosti**, nigde nema PIB-a ni
  matičnog broja. To traži knjigovođa.
- **Probna porudžbina**: napravi je sam, do kraja, i proveri da li je neko
  obavešten. Nisam je slao jer bi to bila prava porudžbina u pravoj bazi.

## 6. Šta je već rešeno u kodu

- `.htaccess`, bundle artifact, GitHub Pages kao staging mirror
- og:image — do sada ga nije bilo nijedna strana, pa je link u Viberu i na
  Fejsbuku bio siv pravougaonik; sad se gradi kartica 1200×630 iz samog logoa
- `theme-color` je bio tamni iz starog perioda, pa je telefon bojio adresnu
  liniju u crno iznad bele strane
- alt tekst na svakom omotu (CMS polje i dalje ima prednost ako ga neko upiše)
- audit ispisuje listu iz tačke 4 posle svake izgradnje

# Lansiranje — šta je spremno, a šta ostaje

Stanje na dan 15. decembra 2026. Sajt je statičan: 233 HTML strane, 220 naslova,
0 pokvarenih linkova. Nema tajnih ključeva u browser kodu i ništa ne glumi
uspešno plaćanje.

## 1. Kako sajt stiže na server

Ovo više nije ručan posao. Svaki `push` na `main` i svako objavljivanje iz
`/admin` pokreće GitHub Action: build, audit, pa `lftp` koji šalje `_bundle`
pravo na hosting. Izmena u adminu je na sajtu za par minuta, bez ičije ruke.

Na serveru (unlimited.rs, cPanel) stoji nalog `deploy@crazyvinylshop.rs` koji
ume samo da piše u document root prodavnice i nigde drugde. Lozinka mu je u
GitHub secrets, ne u skripti.

Brisanje starih fajlova je namerno **isključeno** (`DEPLOY_DELETE` nije
postavljen). Dok se ne uverimo da deploy sleće tačno gde treba, bolje je da
zaostane neki stari fajl nego da pogrešna putanja obriše tuđi sajt. Kad
nekoliko deploya prođe čisto, upali ga.

GitHub Pages ostaje uključen i servira isti bundle — zgodno za proveru.

## 2. Domen

Sajt se seli sa `.rs` na **https://crazyvinylshop.com** (bez `www`). Razlog
nije izbor nego prepreka: `.rs` je registrovan kod Telekoma Srbija, a izmena
DNS zapisa je tamo zaključana i niko se ne javlja. `.com` je kupljen da nas to
ne drži.

Taj domen stoji u `canonical` tagu svake strane, u `sitemap.xml`, u
`robots.txt`, u og linkovima i u JSON-LD podacima. Sve se izvodi iz jedne
linije — `SITE_URL` u `tools/template.py` — pa ako domen ikad opet promeni,
menja se ta linija i sajt se prebilduje.

### Šta treba uraditi

1. **Kod registrara gde je kupljen `.com`** — nameserveri na:
   `dns1.unlimited.rs`, `dns2.unlimited.rs`, `dns3.unlimited.rs`,
   `dns4.unlimited.rs`. Propagacija zna da traje do 24 sata.
2. **U cPanel-u** — dodati `crazyvinylshop.com` kao addon domen, sa document
   rootom **istim** kao postojeći (`/home/markmywo/crazyvinylshop.rs`). Tako
   oba domena serviraju iste fajlove i deploy ostaje jedan.
3. **AutoSSL** — kad DNS prohoda, cPanel sam izda sertifikat za `.com`. Bez
   njega `.htaccess` pravilo za https vrti preusmerenje u krug, pa sajt ne
   otvarati dok katanac ne stoji.
4. **Supabase** → Authentication → URL Configuration — dodati
   `https://crazyvinylshop.com/admin/` među dozvoljene adrese, inače prijava
   u admin baca korisnika na pogrešno mesto.
5. **GitHub secret `DEPLOY_HOST`** — sada je IP adresa i tako radi. Kad DNS
   prohoda, može da pređe na `crazyvinylshop.com`.

### Stari `.rs` domen — ne gasiti ga

Na `.rs` je godinama stajao WordPress sa 1.479 adresa koje Google i dalje
drži u indeksu. Stranica sa porukom „preselili smo se" i linkom **nije**
preusmerenje: čoveku pomaže, pretrazi ne znači ništa, i sve što je stari sajt
zaradio se gubi.

U `.htaccess` već stoji pravilo koje `.rs` (sa `www` i bez) 301 šalje na
`.com`, uz očuvanu putanju — a stare `/vinyls/` adrese se odmah zatim prevode
u nove `/proizvod/`. Ono ne radi ništa dok `.rs` ne bude uperen na ovaj
server, i ne košta ništa dok čeka.

Znači: čim se Telekom javi, `.rs` nameserveri idu na iste `unlimited.rs`
adrese i preusmerenje proradi samo od sebe. `.rs` je plaćen do 1. marta 2027.
Vredi ga produžiti bar još godinu dana posle toga — to je jeftino osiguranje
za rang koji je stari sajt gradio godinama.

**Pažnja pre menjanja `.rs` nameservera:** MX zapis tog domena pokazuje na
sam domen, pa ako postoji aktivan mejl `@crazyvinylshop.rs`, prebacivanje
nameservera preusmerava i poštu. To je jedina stvar ovde koja može tiho da
se pokvari — proveriti pre nego što se dira.

## 3. Posle prebacivanja — pet provera

- [ ] `https://crazyvinylshop.com` se otvara i ima katanac
- [ ] `https://www.crazyvinylshop.com` prebacuje na goli domen
- [ ] izmišljena adresa (`/nema-ovoga/`) daje našu 404 stranu, ne hosting
- [ ] `/admin` se otvara i prijava radi
- [ ] jedna probna porudžbina stigne tamo gde treba (vidi tačku 5)

Kasnije, kad `.rs` bude uperen ovamo, još dve:

- [ ] `https://crazyvinylshop.rs/` vodi na `.com` sa kodom 301
- [ ] `https://crazyvinylshop.rs/vinyls/portishead-dummy/` završi na
      `/proizvod/portishead-dummy-vinil/`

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

# sleeve.glb

Jedan LP omot: 700 trouglova, 10 kB, pravilne proporcije (31,4 × 31,4 cm,
3 mm debljine), zakošene ivice, jedna UV mapa.

## Odakle je

Izvučen iz `VINYLS 4.blend`, paketa koji je vlasnik radnje isporučio
(`vinyls-4.zip`, čuva se uz backup u `Crazy-Vinyl-Shop-backup/`). Paket nosi
55 identičnih omota; geometrija je kod svih ista, pa je u sajt ušao samo
jedan — na sajtu se umnožava, a svaki primerak dobija svoj omot.

## Šta namerno nije ušlo

**Omoti iz paketa.** Tih 55 tekstura su zaštićeni omoti tuđih izdanja. Sajt
na ovu geometriju nanosi *naše* omote, one iz kataloga, u vreme izvršavanja.
Materijal `cover.164` je zato ostao bez slike — on je površina koja čeka
teksturu, ne slika sama.

**Puna tekstura kartona.** Original je 1,8 MB grube hartije za ivicu široku
28 poligona. Smanjena je na 128 px: i dalje je hartija, a dvesta puta je
manja. To je razlika između 1,9 MB i 10 kB.

## Kako se ponovo izvozi

Treba Blender (ovde je rađeno sa 3.4.1) i `vinyls-4.zip`. Postupak je u
istoriji ove grane; ukratko: zadrži `VINYL.164`, ukloni slike iz `cover.*`
materijala, smanji `cardboard` na 128 px, izvezi kao GLB sa Draco
kompresijom.

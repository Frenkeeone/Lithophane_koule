# Lithophane koule – náhled se světlem

Webový nástroj, který ze STL lithophane koule udělá náhled, jako by uvnitř svítilo světlo.
Jas každého místa se počítá podle tloušťky stěny, kterou světlo prochází.

**Nástroj:** https://frenkeeone.github.io/Lithophane_koule/

## Jak poslat náhled zákazníkovi
1. Otevři nástroj, nahraj STL, nastav světlo a pohled.
2. Klikni na **Připravit odkaz pro zákazníka** → **Stáhnout soubor** (STL se zmenší zhruba 15×).
3. Soubor nahraj sem do složky `nahledy` (Add file → Upload files).
4. Zákazníkovi pošli odkaz `https://frenkeeone.github.io/Lithophane_koule/?k=NAZEV`.

Pozor: repozitář je veřejný, takže kdo zná adresu repozitáře, uvidí i soubory náhledů.

## Úpravy kódu
Zdroj je v `src/` (Three.js). Po změně spusť `./build.sh`, který znovu vytvoří `index.html`.

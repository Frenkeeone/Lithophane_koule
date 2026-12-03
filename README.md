# Lithophane koule – náhled se světlem

Webový nástroj, který ze STL lithophane koule udělá náhled, jako by uvnitř svítilo světlo.
Jas každého místa se počítá podle tloušťky stěny, kterou světlo prochází.

**Nástroj:** https://frenkeeone.github.io/Lithophane_koule/

## Jak poslat náhled zákazníkovi
1. Otevři nástroj, nahraj STL, nastav světlo a pohled (případně **Obrátit vzhůru nohama**).
2. Klikni na **Připravit odkaz pro zákazníka** → **Nahrát a vytvořit odkaz**.
3. Odkaz se zkopíruje do schránky a funguje hned – pošli ho zákazníkovi.

Poprvé nástroj chce GitHub token (Fine-grained, jen pro tento repozitář, Contents: Read and write).
Uloží se jen v prohlížeči. Bez tokenu jde náhled stáhnout a nahrát do složky `nahledy` ručně.
Staré náhledy smažeš ve stejném okně v seznamu **Nahrané náhledy**.

Pozor: repozitář je veřejný, takže kdo zná adresu repozitáře, uvidí i soubory náhledů.

## Úpravy kódu
Zdroj je v `src/` (Three.js). Po změně spusť `./build.sh`, který znovu vytvoří `index.html`.

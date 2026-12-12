# Tikety

Každý tiket rieši jednu konkrétnu vec, ktorá sa dá urobiť v jednej konverzácii a skontrolovať v jednom diffe. Šablóna: [TEMPLATE.md](TEMPLATE.md).

## Postup

1. **Diskusia** o funkcii s Claude, potom `/ticket` zapíše tiket (stav `draft`).
2. **Kontrola:** keď je tiket úplný a nemá otvorené otázky, stav sa zmení na `ready`.
3. **Implementácia** v novej konverzácii: `/implement T-xxx` (vlastná vetva `tiket/T-xxx-…` z `dev`, stav `in-progress` → `review`).
4. **Revízia** vlastníkom projektu, merge vetvy tiketu do `dev`, stav `done`. Z `dev` sa do `main` (nasadenie) merguje samostatne, na výslovnú žiadosť.

Stavy: `draft` → `ready` → `in-progress` → `review` → `done`.

## Prehľad

| Tiket | Názov | Fáza | Stav | Závisí od |
|---|---|---|---|---|
| [T-001](T-001-supabase-schema.md) | Supabase projekt a databázová schéma | 1 | review | – |
| [T-002](T-002-prihlasenie.md) | Prihlásenie cez Google a odhlásenie | 1 | done | – |
| [T-003](T-003-ukladanie-oznaceni.md) | Ukladanie označení do databázy | 1 | draft | T-001, T-002 |
| [T-004](T-004-vrstva-prejdenych.md) | Vrstva prejdených úsekov z databázy | 1 | draft | T-003 |
| [T-005](T-005-undo-offline.md) | Undo a hlásenie pri výpadku internetu | 1 | draft | T-003 |
| [T-006](T-006-ucet-zmazanie.md) | Stránka účtu a zmazanie účtu | 1 | draft | T-002 |
| [T-007](T-007-uvodna-stranka.md) | Úvodná stránka s cenníkom (mesačné a ročné predplatné) | 4 | review | – |
| [T-008](T-008-menu-uctu.md) | Menu účtu vpravo hore na mape | 1 | draft | T-002 |

## Ďalšie kroky (stav k 11. 12. 2026)

Kde sme skončili: databáza v skutočnom Supabase projekte je hotová (schéma, RLS, 41 065 úsekov naimportovaných a overených). Práca na T-001 je na vetve `tiket/T-001-supabase-schema` (pushnutá), tiket je v stave `review`.

1. **Revízia T-001 a merge do `dev`.** Pozrieť zmeny na vetve `tiket/T-001-supabase-schema`, potom merge do `dev` a stav tiketu `done`. Až po merge bude v `dev` aj testovacia databáza (`scripts/`, `supabase/`) a jej popis v `CLAUDE.md`.
2. **T-007 (úvodná stránka) uzavrieť.** Je už zmergovaná v `dev`, ale stále v stave `review`. Skontrolovať a prepnúť na `done`.
3. **T-003: Ukladanie označení do databázy.** Ďalšia veľká funkcia. Tiket je `draft`: najprv diskusia a `/ticket` (doriešiť otvorenú otázku o označeniach pred prihlásením, mapa je však už len za prihlásením), stav `ready`, potom `/implement T-003`.
4. **Potom T-004** (vrstva prejdených úsekov z databázy), ďalej T-005, T-006, T-008.
5. **Nasadenie:** `dev` je pred `main` (prihlásenie a úvodná stránka ešte nie sú na GitHub Pages). Merge `dev` → `main` keď vlastník rozhodne. GitHub secrets pre Supabase sú pripravené.

Dobré vedieť:
- Supabase na bezplatnom pláne po zhruba týždni nečinnosti projekt pozastaví. Pred prácou ho treba v dashboarde obnoviť (Restore).
- Heslo databázy bolo 11. 12. 2026 zmenené a je v `pipeline/.env` (nie je v gite). Nájdeš ho v Supabase: Database → Settings, alebo tlačidlo Connect.
- Nič z toho nič nestojí: Supabase, Mapy.com (Basic), GitHub Pages aj Google prihlásenie sú na bezplatných plánoch.

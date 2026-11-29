# Excello — test requirements (for TestSprite)

**App under test:** https://besimozer17.github.io/excello/ (public, no login, no backend; a spreadsheet web app that runs fully in the browser). UI language: Turkish. Two interfaces exist: a modern table view and a classic spreadsheet grid (klasik). Test both, on desktop (1440 px) and on a phone-sized viewport (390 px), in light and dark theme.

Data stays in the browser only. Do not upload real files; create test data by typing.

## Test data to create first
A sheet with headers in row 1: `Ürün`, `Durum`, `Adet`, `Fiyat`, `Tutar`, and at least 8 rows. `Tutar` is a formula column (`=C2*D2`, filled down). Add a second sheet `Sayfa2`.

## What to verify

1. **Cell editing and formulas** — typing values, `=C2*D2`, `=TOPLA(D2:D9)` / `=SUM(D2:D9)`, Turkish and English function names both work; editing a source cell updates dependents; Ctrl+Z / Ctrl+Y undo and redo each step exactly once.
2. **Copy / paste** — copy the whole formula column `Tutar` (or a block of formula cells) and paste it into an empty column: the pasted cells must show the SAME numbers, never all zeros. A notification offers "Formül olarak yapıştır". Pasting a formula one row down next to real data must keep it a formula. Copy / paste between sheets, multi-range (Ctrl+click) copy, cut + paste.
3. **Command language (command / formula bar)** — each of these must change the sheet as described and be undoable:
   - `list Ürün and Tutar if Tutar > 1000 to Sayfa2!A1` (filtered list on another sheet)
   - `sum Fiyat to H1`, `avg Fiyat if Durum == "Aktif"` (the condition must be respected)
   - `Fiyat color yellow`, `color red when Fiyat > 3000`
   - `del K`, `clear K`, `move K1:K3 to M1`
   - chaining with `then`: `list Ürün to K then K2:K5 color yellow`
   - `lookup K1 in Sayfa2 get Fiyat to L1`
   - `graph x Ürün y Tutar to K1` (a chart appears)
4. **Live mirroring between sheets** — `list Ürün and Tutar if Tutar > 1000 to Sayfa2!A1 live`; then change a price on the first sheet: Sayfa2 must update by itself, rows appearing / disappearing as the filter result changes. `lives` lists live links, `del live 1` removes one.
5. **Live colour rules** — `rule Fiyat > 3000 color red`; change a value across the threshold: the colour follows. `rule Fiyat > 3000 color red in Sayfa2`, `rules`, `del rule 1`. The "Renk kuralı…" dialog lists the same rules.
6. **Error help and auto-fix** — type a wrong command (`lokup K1 in Sayfa2 get Fiyat to L1`, `list Fiat to K1`, `=TOPL(D2:D9)`, `color red when Durum == Aktif`): a hint strip must appear naming the wrong part and offering a corrected command; accepting it puts the fix in the bar and shows a preview; nothing is applied until Enter. A correct command must NOT produce a warning. While still typing a half-finished command, no error strip should pop up.
7. **Help ("Bilgi", ? button and F1)** — opens a searchable command dictionary; searching `renk` shows `color` first; each entry shows a before → after example table; "Dene" previews and "Vazgeç" leaves the sheet unchanged; Esc closes; group chips are navigable with arrow keys.
8. **Autocomplete** — typing `look` suggests `lookup`; after `color ` colour names; after `to ` sheet names. The suggestion list must not cover the block strip or the table rows being edited.
9. **Files** — export to .xlsx and re-import: values, formulas, colours, colour rules and live lists survive the round trip. CSV import.
10. **Layout / accessibility** — at 390 px nothing overflows horizontally, the formula bar stays usable while typing, dialogs fit the screen; dark theme text is readable on coloured cells; all dialogs close with Esc; no console errors during any flow.
11. **PWA** — page loads offline after the first visit (service worker); the reported cache version is `excello-v40`.

## Out of scope
The AI assistant tab (needs the desktop app), the downloadable Windows .exe, and anything requiring an account.

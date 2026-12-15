# botw-totk-tracker

A local-first exploration and collection tracker for **Breath of the Wild** and **Tears of the Kingdom**.

Mark progress by hand, keep separate profiles for each playthrough, and find what remains on a map or checklist. Optionally import a save to update progress in bulk. Saves are read in the browser and are never modified or uploaded.

<p align='center'>
<img src='./assets/screenshot.png' alt="English interface showing Breath of the Wild exploration progress and unopened chests on the Hyrule map" />
</p>

## Features

- Interactive maps for BOTW and TOTK's Sky, Surface, and Depths, with category and text filters.
- Separate profiles for BOTW Normal Mode, BOTW Master Mode, and TOTK.
- Import a save file or a folder. Folder imports can detect BOTW mode from companion metadata.
- Sync supported BOTW progress from Zelda Notes through the optional [Chrome extension](docs/zelda-notes-extension.md), with separate Nintendo account links for local profiles.
- Replay Hero’s Path from complete save folders, with forward and reverse playback, seeking, three speeds, and warp and death effects.
- Browse both maps without a save, or create a profile and mark progress by hand.
- Track shrines, treasure chests, Koroks, quests, and other collection records. Updating a profile from a save preserves manual marks for points whose progress cannot be read from that save.
- View shrine and Divine Beast chest contents and mark each chest independently of shrine completion. Track records without map coordinates, such as compendium entries and recipes, from the collection page.
- Follow taksaru's BOTW collection route from the current profile, with numbered objectives, shared completion marks, and step-by-step navigation. The existing guide link opens the relevant walkthrough chapter.
- Open objective wiki guides directly from point details, including individual Korok sections and shop inventory tables.
- Check Lynel weapon types and arrows in point details, or search for them in the checklist.
- Search BOTW weapons, bows, shields, and armor by name and category, filter their map locations by acquisition method, and view equipment stats, bonus ranges, and armor upgrade materials.
- Browse and search BOTW gathering materials in Simplified/Traditional Chinese, Japanese, Korean, or English with original transparent inventory sprites, inspect their locations on the map alongside customizable reference landmarks (Shrines and Sheikah Towers by default), and check verified time, weather, shop stock, and respawn conditions. Dynamic spawn areas are identified separately from fixed placements; gathering never changes collection progress.
- Find overworld Guardian Stalkers, Skywatchers, Turrets, and Decayed Guardians in BOTW, with separate filters and manual completion marks.
- Export and restore individual profiles or all profiles as JSON.
- English, Simplified Chinese, Traditional Chinese, Japanese, and Korean interfaces, with official localized game names where available.

## Protecting progress

The site requests persistent browser storage automatically. Browsers can decline this request, and clearing site data still removes local profiles. On supported desktop browsers, choose a folder in **Settings → Import & backup** to keep an independent copy. Other browsers support manual JSON export.

The tracker creates a `Zelda Notes Backups` subfolder. It batches changes for 30 seconds before updating `latest.json` and attempts an earlier save when the page goes into the background. Use **Back up now** before closing if you have pending changes. Daily snapshots cover the last 30 calendar days. Separate `before-*.json` copies made before imports, restores, syncs and deletions stay until you remove them. The operation stops if a configured folder cannot accept the safety copy.

After a browser reset, select the folder again and preview the latest backup, or import any dated JSON file. Restoring as a new profile leaves existing profiles intact. If storage fails while the page is open, export the last readable in-memory copy before refreshing. It may lack the last failed change.

## Credits

- [taksaru's BOTW spoiler-free walkthrough](https://gamefaqs.gamespot.com/switch/189707-the-legend-of-zelda-breath-of-the-wild/faqs/76921/introduction) — current collection-route order, version 2.05, updated March 26, 2024. Walkthrough text and maps remain on GameFAQs; the tracker stores catalog references and source evidence.
- [jv-prado/hyrule-tracker](https://github.com/jv-prado/hyrule-tracker) and [LucieTheFool/boomerang-tracker](https://github.com/LucieTheFool/boomerang-tracker) contributors — community map metadata, adapted under the MIT license.
- [leoetlino/botw](https://github.com/leoetlino/botw) and [ZeldaMods radar](https://github.com/zeldamods/radar) — original equipment and material placements, appearance conditions, shop relationships, stats, and five-language game names. The two Stealthfin Trout lake areas are documented by [Zelda Dungeon](https://www.zeldadungeon.net/wiki/Stealthfin_Trout).
- [The Spriters Resource](https://www.spriters-resource.com/wii_u/thelegendofzeldabreathofthewild/), Random Talking Bush, SciresM, and [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors/tree/master/zelda-botw/assets) — original inventory sprite sheets. Game artwork remains Nintendo’s property.
- [ZeldaMods BOTW Object Map](https://objmap.zeldamods.org/) and [TOTK Object Map](https://objmap-totk.zeldamods.org/) — map imagery and game-data research.
- [Zelda Dungeon maps](https://github.com/zeldadungeon/maps) and [botw-unexplored](https://github.com/lud99/botw-unexplored) — Korok marker IDs and wiki destination references; walkthrough text and images remain on the external site.
- [Zelda Xtreme](https://www.zeldaxtreme.com/tears-of-the-kingdom/map/) — reference artwork for the game-asset exploration SVGs.
- [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors), MrCheeze and McSpazzy — save-format and completion-flag research.
- [zephenryus](https://gist.github.com/zephenryus/e46c797ccecf6134d4245bb9f2e5e2a5) and [Peter Marheine](https://www.taricorp.net/2023/totk-footprints/) — BOTW and TOTK Hero’s Path format research.
- [sh0wer1ee/BotwText](https://github.com/sh0wer1ee/BotwText) and [sh0wer1ee/TotkText](https://github.com/sh0wer1ee/TotkText) — localized game-name indexes.
- Favicon vector from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Triforce.svg).

Game imagery and text belong to Nintendo. Third-party notices are preserved in [NOTICE](public/catalogs/NOTICE.txt); equipment and material provenance and input-map hashes are recorded in [equipment sources](public/equipment/sources.json) and [material sources](public/materials/sources.json); source manifests are included with the [catalogs](public/catalogs/sources.json) and [localized names](public/labels/sources.json).

## License

[MIT](./LICENSE.md) License © [jinghaihan](https://github.com/jinghaihan)

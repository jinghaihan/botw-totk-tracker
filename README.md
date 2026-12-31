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
- Sync supported BOTW and TOTK progress from Zelda Notes through the optional [Chrome extension](docs/zelda-notes-extension.md), with separate Nintendo account links for local profiles.
- Replay Hero’s Path from complete save folders, with forward and reverse playback, seeking, three speeds, and warp and death effects.
- Browse both maps without a save, or create a profile and mark progress by hand.
- Track shrines, treasure chests, Koroks, quests, and other collection records. Updating a profile from a save preserves manual marks for points whose progress cannot be read from that save.
- View shrine and Divine Beast chest contents and mark each chest independently of shrine completion. Track records without map coordinates, such as compendium entries and recipes, from the collection page.
- Follow taksaru's BOTW and [TOTK collection routes](docs/totk-route.md) from the current profile, with numbered objectives, shared completion marks, and step-by-step navigation. The existing guide link opens the relevant walkthrough chapter.
- Zoom in on Korok puzzle screenshots and open wiki guides or shop inventories from point details.
- Check Lynel weapon types and arrows in point details, or search for them in the checklist.
- Search equipment in both games, filter acquisition methods, and compare stats and armor upgrades. Mark armor and linked chest sources complete. TOTK distinguishes decayed and pristine weapons.
- Find gathering spots, ore deposits, wildlife, and shops in both games. Switch between Sky, Surface, and Depths in TOTK.
- Find overworld Guardian Stalkers, Skywatchers, Turrets, and Decayed Guardians in BOTW, with separate filters and manual completion marks.
- Export and restore profiles as JSON, or [back them up automatically](docs/backups.md) to a local folder on supported desktop browsers.
- English, Simplified Chinese, Traditional Chinese, Japanese, and Korean interfaces, with official localized game names where available.

## Credits

**Special thanks to [Zelda Dungeon Wiki](https://www.zeldadungeon.net/wiki/)** and everyone who captured, uploaded, and organized the Korok puzzle screenshots for [Breath of the Wild](https://www.zeldadungeon.net/wiki/Category:Breath_of_the_Wild_Korok_Location_Files) and [Tears of the Kingdom](https://www.zeldadungeon.net/wiki/Category:Tears_of_the_Kingdom_Korok_Location_Files). Zelda Notes loads these images directly from the wiki.

- [taksaru's BOTW spoiler-free walkthrough](https://gamefaqs.gamespot.com/switch/189707-the-legend-of-zelda-breath-of-the-wild/faqs/76921/introduction) — current collection-route order, version 2.05, updated March 26, 2024. Walkthrough text and maps remain on GameFAQs; the tracker stores catalog references and source evidence.
- [taksaru's TOTK spoiler-free walkthrough](https://gamefaqs.gamespot.com/switch/266202-the-legend-of-zelda-tears-of-the-kingdom/faqs/80877/introduction) — TOTK collection-route order, version 1.02, updated October 24, 2023. Additional cave entrances, Bubbulfrogs and shrine chests use explicit parent context. Walkthrough text and maps remain on GameFAQs.
- [jv-prado/hyrule-tracker](https://github.com/jv-prado/hyrule-tracker) and [LucieTheFool/boomerang-tracker](https://github.com/LucieTheFool/boomerang-tracker) contributors — community map metadata, adapted under the MIT license.
- [leoetlino/botw](https://github.com/leoetlino/botw) and [ZeldaMods radar](https://github.com/zeldamods/radar) — original equipment and material placements, appearance conditions, shop relationships, stats, and five-language game names. The two Stealthfin Trout lake areas are documented by [Zelda Dungeon](https://www.zeldadungeon.net/wiki/Stealthfin_Trout).
- [The Spriters Resource](https://www.spriters-resource.com/wii_u/thelegendofzeldabreathofthewild/), Random Talking Bush, SciresM, and [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors/tree/master/zelda-botw/assets) — original inventory sprite sheets. Game artwork remains Nintendo’s property.
- [Phil’s TOTK Data Spreadsheet](https://docs.google.com/spreadsheets/d/1fBvQ17WHP3ASgtO8ode_rf1g4DfEHErMrHwwLppNTJM) — equipment stats, armor upgrades, shops, and ore drops. [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors/tree/ecc3d0335d41dd5c28bb3bb97fbea6e287f3e74d/zelda-totk/assets/item_icons) — TOTK inventory icons © Nintendo.
- [ZeldaMods BOTW Object Map](https://objmap.zeldamods.org/) and [TOTK Object Map](https://objmap-totk.zeldamods.org/) — map imagery and game-data research.
- [Zelda Dungeon maps](https://github.com/zeldadungeon/maps) and [botw-unexplored](https://github.com/lud99/botw-unexplored) — Korok marker IDs and wiki destination references.
- [Zelda Xtreme](https://www.zeldaxtreme.com/tears-of-the-kingdom/map/) — reference artwork for the game-asset exploration SVGs.
- [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors), MrCheeze and McSpazzy — save-format and completion-flag research.
- [zephenryus](https://gist.github.com/zephenryus/e46c797ccecf6134d4245bb9f2e5e2a5) and [Peter Marheine](https://www.taricorp.net/2023/totk-footprints/) — BOTW and TOTK Hero’s Path format research.
- [sh0wer1ee/BotwText](https://github.com/sh0wer1ee/BotwText) and [sh0wer1ee/TotkText](https://github.com/sh0wer1ee/TotkText) — localized game-name indexes.
- Favicon vector from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Triforce.svg).

Game imagery and text belong to Nintendo. Third-party notices are preserved in [NOTICE](public/catalogs/NOTICE.txt); equipment and material provenance and input-map hashes are recorded in [equipment sources](public/equipment/sources.json) and [material sources](public/materials/sources.json); source manifests are included with the [catalogs](public/catalogs/sources.json) and [localized names](public/labels/sources.json).

## License

[MIT](./LICENSE.md) License © [jinghaihan](https://github.com/jinghaihan)

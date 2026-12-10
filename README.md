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
- Replay Hero’s Path from complete save folders, with forward and reverse playback, seeking, three speeds, and warp and death effects.
- Browse both maps without a save, or create a profile and mark progress by hand.
- Track shrines, treasure chests, Koroks, quests, and other collection records. Updating a profile from a save preserves manual marks for points whose progress cannot be read from that save.
- View shrine and Divine Beast chest contents and mark each chest independently of shrine completion. Track records without map coordinates, such as compendium entries and recipes, from the collection page.
- Follow taksaru's BOTW collection route from the current profile, with numbered objectives, shared completion marks, and step-by-step navigation. The existing guide link opens the relevant walkthrough chapter.
- Open objective wiki guides directly from point details, including individual Korok sections and shop inventory tables.
- Check Lynel weapon types and arrows in point details, or search for them in the checklist.
- Browse and search BOTW gathering materials in Simplified/Traditional Chinese, Japanese, Korean, or English with original transparent inventory sprites, inspect their locations on the map alongside customizable reference landmarks (Shrines and Sheikah Towers by default), and check verified time, weather, shop stock, and respawn conditions. Dynamic spawn areas are identified separately from fixed placements; gathering never changes collection progress.
- Find overworld Guardian Stalkers, Skywatchers, Turrets, and Decayed Guardians in BOTW, with separate filters and manual completion marks.
- Export and restore individual profiles or all profiles as JSON.
- English, Simplified Chinese, Traditional Chinese, Japanese, and Korean interfaces, with official localized game names where available.

## Development

Run `pnpm install` and `pnpm dev`. Open **Route** while browsing BOTW or using a BOTW profile. Browsing the route and selecting points do not create a profile. The first progress change creates an empty profile in the selected mode and saves that mark together, just like marking progress on the map. The route resumes at the first incomplete required objective, skipping optional ordinary overworld chests; EX and interior chests still count. Once required objectives are complete, it resumes at the last required objective. Use **Complete and next** to save the current mark and advance, or mark it separately to stay on the current point. Search the route directory by name or step number to locate matching steps in the complete list and center their map points. Enter and Shift+Enter move between matches. All route steps remain available while searching. Selecting or playing the route never marks objectives automatically. Use the map-landmarks button to show categories with points outside the route, inspect those points, and mark them in the same profile while keeping the current route step. Fully covered categories are omitted from this menu; numbered route points remain visible independently of these switches.

The route follows [taksaru's spoiler-free walkthrough, version 2.05](https://gamefaqs.gamespot.com/switch/189707-the-legend-of-zelda-breath-of-the-wild/faqs/76921/introduction), in article and map order. It covers all 900 Koroks, 120 base-game shrines, 16 DLC shrines, 205 shrine-interior chests, all 35 Divine Beast chests, seven Final Trial chests, 18 memories, 15 towers, 40 Hinoxes, 40 Taluses, and four ordinary Molduga, alongside selected overworld chests and other objectives. Shrine chests are listed before shrine completion even when the author does not list their contents. The Divine Beast order is Ruta, Medoh, Rudania, then Naboris. Their 7, 8, 11, and 9 chests respectively are listed before each Beast is completed, with independent opening flags and dungeon walkthrough links; these supplementary checks do not claim individual openings in taksaru’s article. The Final Trial and its seven chests are included at the author’s chapter 17 return to the Shrine of Resurrection. EX chests use the ordinary chest icon in purple. The guide's last chapter is a general post-game checklist rather than another numbered collection segment.

Named-location stops follow the author's explicit visits and reminders, including Stolock Bridge above Goron City. No additional places are inserted to fill discovery coverage. This route does not guarantee 100% map completion. The existing discovery audit describes the full catalog independently; it does not establish coverage of this route. For a location stop, enter the actual place and confirm that its name appears in the game before marking it complete.

Every routed quest appears once, at acceptance, to help avoid missing quests. Later turn-ins and quest-completion visits are omitted. Its checkbox uses the same quest record as the map and collection checklist, so checking or unchecking either view updates both. There is no separate acceptance status. Existing marks from the earlier route preview are preserved in the shared records. Pickup and trial completion locations are not substituted for missing acceptance locations; the [route evidence](scripts/botw-taksaru-evidence.json) records those omissions. The article also omits Master Mode-exclusive chests and Lynels. Its DLC-only Molduking and Igneo Talus Titan encounters have no corresponding objective in the current catalog.

Completed adjacent objectives have solid connecting legs; pending legs remain dashed. Smoothed connections show objective order rather than terrain navigation. Explicit warps break connecting legs. The map, list, controls, and detail layout are unchanged by the route replacement.

Race Koroks show a white line from the starting stump to the finish, with both coordinates in the details. The route visits the stump before the finish while keeping one collection objective and its existing completion record. All 46 starting positions are matched through the game's goal-to-stump actor references.

The [Zelda Notes adapter](docs/zelda-notes.md) maps decoded BOTW progress to existing catalog IDs independently of the login or synchronization method. It retains state differences, including shrine visits versus clears and quest completion versus the route's acceptance checkbox. This is a data adapter with an explicit unresolved-point report; there is no account connection or synchronization interface yet.

## Credits

- [taksaru's BOTW spoiler-free walkthrough](https://gamefaqs.gamespot.com/switch/189707-the-legend-of-zelda-breath-of-the-wild/faqs/76921/introduction) — current collection-route order, version 2.05, updated March 26, 2024. Walkthrough text and maps remain on GameFAQs; the tracker stores catalog references and source evidence.
- [jv-prado/hyrule-tracker](https://github.com/jv-prado/hyrule-tracker) and [LucieTheFool/boomerang-tracker](https://github.com/LucieTheFool/boomerang-tracker) contributors — community map metadata, adapted under the MIT license.
- [leoetlino/botw](https://github.com/leoetlino/botw) and [ZeldaMods radar](https://github.com/zeldamods/radar) — original material placements, appearance conditions, shop relationships, and five-language material and nearby-location names. The two Stealthfin Trout lake areas are documented by [Zelda Dungeon](https://www.zeldadungeon.net/wiki/Stealthfin_Trout).
- [The Spriters Resource](https://www.spriters-resource.com/wii_u/thelegendofzeldabreathofthewild/), Random Talking Bush, SciresM, and [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors/tree/master/zelda-botw/assets) — original inventory sprite sheets. Game artwork remains Nintendo’s property.
- [ZeldaMods BOTW Object Map](https://objmap.zeldamods.org/) and [TOTK Object Map](https://objmap-totk.zeldamods.org/) — map imagery and game-data research.
- [Zelda Dungeon maps](https://github.com/zeldadungeon/maps) and [botw-unexplored](https://github.com/lud99/botw-unexplored) — Korok marker IDs and wiki destination references; walkthrough text and images remain on the external site.
- [Zelda Xtreme](https://www.zeldaxtreme.com/tears-of-the-kingdom/map/) — reference artwork for the game-asset exploration SVGs.
- [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors), MrCheeze and McSpazzy — save-format and completion-flag research.
- [zephenryus](https://gist.github.com/zephenryus/e46c797ccecf6134d4245bb9f2e5e2a5) and [Peter Marheine](https://www.taricorp.net/2023/totk-footprints/) — BOTW and TOTK Hero’s Path format research.
- [sh0wer1ee/BotwText](https://github.com/sh0wer1ee/BotwText) and [sh0wer1ee/TotkText](https://github.com/sh0wer1ee/TotkText) — localized game-name indexes.
- Favicon vector from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Triforce.svg).

Game imagery and text belong to Nintendo. Third-party notices are preserved in [NOTICE](public/catalogs/NOTICE.txt); material provenance and input-map hashes are recorded in [material sources](public/materials/sources.json); source manifests are included with the [catalogs](public/catalogs/sources.json) and [localized names](public/labels/sources.json).

## License

[MIT](./LICENSE.md) License © [jinghaihan](https://github.com/jinghaihan)

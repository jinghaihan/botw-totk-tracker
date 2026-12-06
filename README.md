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
- View shrine chest contents and mark each chest independently of shrine completion. Track records without map coordinates, such as compendium entries and recipes, from the collection page.
- Follow a BOTW collection route from the current profile, with numbered objectives, shared completion marks, and step-by-step navigation. Recorded objectives include direct video links to the matching part and timestamp; objectives without a recorded timestamp have no video link.
- Open objective wiki guides directly from point details, including individual Korok sections and shop inventory tables.
- Check Lynel weapon types and arrows in point details, or search for them in the checklist.
- Find overworld Guardian Stalkers, Skywatchers, Turrets, and Decayed Guardians in BOTW, with separate filters and manual completion marks.
- Export and restore individual profiles or all profiles as JSON.
- English, Simplified Chinese, Traditional Chinese, Japanese, and Korean interfaces, with official localized game names where available.

## Development

Run `pnpm install` and `pnpm dev`. Select a BOTW profile and open **Route** from the main navigation. The route resumes at the first incomplete required objective, skipping optional ordinary overworld chests; EX and shrine chests still count. Once required objectives are complete, it resumes at the last required objective. Use **Complete and next** to save the current mark and advance, or mark it separately to stay on the current point. Selecting or playing the route never marks objectives automatically. Use the map-landmarks button to inspect nearby shrines, towers, towns, and stables while keeping the current route step.

The route covers all 900 Koroks, 120 base-game shrines, 16 DLC shrines, and 18 memories, alongside selected chests and other objectives. Named-location visits are integrated into that order, including task stops such as the Northern Icehouse and Tarrey Town. A checked-in discovery audit associates every MainField map discovery field with an explicit stop, a required task visit, or a recorded objective inside its discovery area; these fields are not the official map-percentage denominator. The route shares progress with the map and checklist and filters Master Mode encounters. Completed adjacent objectives have solid connecting legs; pending legs remain dashed. Smoothed connections show objective order rather than terrain navigation. For location stops, enter the actual place at ground level and confirm its name appears in the game before marking it complete.

Race Koroks show a white line from the starting stump to the finish, with both coordinates in the details. The route visits the stump before the finish while keeping one collection objective and its existing completion record. All 46 starting positions are matched through the game's goal-to-stump actor references.

## Credits

- [Ajiao's BOTW 100% collection walkthrough](https://www.bilibili.com/video/BV1pPpJ6QEUb) — reference for collection-route ordering, matched to the tracker's existing map points.
- [jv-prado/hyrule-tracker](https://github.com/jv-prado/hyrule-tracker) and [LucieTheFool/boomerang-tracker](https://github.com/LucieTheFool/boomerang-tracker) contributors — community map metadata, adapted under the MIT license.
- [ZeldaMods BOTW Object Map](https://objmap.zeldamods.org/) and [TOTK Object Map](https://objmap-totk.zeldamods.org/) — map imagery and game-data research.
- [Zelda Dungeon maps](https://github.com/zeldadungeon/maps) and [botw-unexplored](https://github.com/lud99/botw-unexplored) — Korok marker IDs and wiki destination references; walkthrough text and images remain on the external site.
- [Zelda Xtreme](https://www.zeldaxtreme.com/tears-of-the-kingdom/map/) — reference artwork for the game-asset exploration SVGs.
- [marcrobledo/savegame-editors](https://github.com/marcrobledo/savegame-editors), MrCheeze and McSpazzy — save-format and completion-flag research.
- [zephenryus](https://gist.github.com/zephenryus/e46c797ccecf6134d4245bb9f2e5e2a5) and [Peter Marheine](https://www.taricorp.net/2023/totk-footprints/) — BOTW and TOTK Hero’s Path format research.
- [sh0wer1ee/BotwText](https://github.com/sh0wer1ee/BotwText) and [sh0wer1ee/TotkText](https://github.com/sh0wer1ee/TotkText) — localized game-name indexes.
- Favicon vector from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Triforce.svg).

Game imagery and text belong to Nintendo. Third-party notices are preserved in [NOTICE](public/catalogs/NOTICE.txt); source manifests are included with the [catalogs](public/catalogs/sources.json) and [localized names](public/labels/sources.json).

## License

[MIT](./LICENSE.md) License © [jinghaihan](https://github.com/jinghaihan)

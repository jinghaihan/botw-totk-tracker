# TOTK collection route

The route follows taksaru's [version 1.02 walkthrough](https://gamefaqs.gamespot.com/switch/266202-the-legend-of-zelda-tears-of-the-kingdom/faqs/80877/introduction), updated October 24, 2023. All 15 chapters were read from the complete article pages. Walkthrough prose and images remain on GameFAQs. The tracker stores catalog references, factual source positions and evidence hashes.

The route contains 2,553 objectives, including all 900 Korok puzzles (1,000 seeds), 152 shrines, 120 Lightroots, 147 caves with 197 entrances, 147 Bubbulfrogs, 58 wells, 81 Addison signs and 166 shrine-interior chests.

Source objectives retain article order. Exact names, puzzle identity, coordinates and named cave, island, well or stable context establish existing catalog IDs. Source coordinate and spelling discrepancies are recorded in [the evidence manifest](../scripts/totk-taksaru-evidence.json). The malformed embedded Korok 528 objective is split into two visits. The two coordinate-free eye balloons at Hebra Great Skeleton form one source group. Their catalog IDs are retained without claiming an individual left/right identification.

The guide introduction requires every cave entrance and Bubbulfrog. Additional entrances and Bubbulfrogs are grouped within the final source visit to their cave. Shrine-interior chests precede shrine completion. These are explicitly identified as parent-context objectives in the evidence manifest. They are not represented as independent article bullets. These additions use existing individual completion flags.

The route shares profile annotations, bookmarks, virtual lists, completion filtering, clustering and playback with BOTW. Navigating to an objective selects its map layer. Markers, puzzle paths, landmarks and connecting lines use the displayed layer. Layer transitions and source warps break connecting lines. The Skull Lake Cave Stalnox uses its surface cave context while retaining its existing completion ID.

Route completion is separate from map percentage. Only source-established map discoveries appear in the route. Discovery coverage remains independently available on the map and checklist. The guide has no explicit objective for The Mother Goddess Statue or The White Bird's Guidance. Those remain in the normal collection tracker. Source labels such as Night Terror and the Gerudo Great Skeleton quest label under the Hebra section have no unambiguous new catalog objective. Medal awards, monster-photo examples, narrative directions and repeated visits do not create additional completion flags.

Run `node scripts/build-totk-route.mjs` to regenerate route data from the evidence manifest. The builder verifies that every referenced catalog ID and chapter exists and rejects duplicate completion IDs.

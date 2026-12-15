# Publishing

- Deploy to Netlify only when the user explicitly requests a release.
- Never deploy for a UI change, screenshot, preview, or routine verification.
- Commits and pushes are authorized during normal work. This authorization does not include creating releases or deploying.
- Create a release only when the user explicitly requests one.
- Verify UI changes using a local development or preview server.

## Git history

- Keep branch history linear. Merge pull requests with squash merge so each PR contributes one commit.
- Update branches with rebase. Do not create merge commits or use merge-based pulls.

## UI screenshots

- Use an isolated headless browser for local screenshots; do not attach to the user's interactive browser unless the task needs that session.
- Give navigation and capture explicit timeouts. After a failure, inspect the error before retrying; do not repeat a failing capture path indefinitely.
- Save each successful screenshot immediately and verify the image before replacing README assets.
- Screenshot updates do not require rerunning the full test suite or deploying the site.

## Data lists

- Use the shared measured virtual list for scrollable data lists. Do not add manual pagination, show-more buttons, or a separate list-window implementation. Keep search, selection, and return scroll positions working with virtualized rows.
- Perform local UI checks yourself. Request Gemini or another external UI review only when the user explicitly asks for that review.

## README

- Keep the project introduction, screenshot, Features, Credits, and License. Summarize each feature briefly in the existing list. Put instructions, implementation details, and troubleshooting in `docs/` and link from the relevant feature when useful.

## Language

- Write documentation, code comments, and developer-facing messages in English.
- Keep localized UI copy in the i18n resources; Chinese text is appropriate only for localization data and tests that verify it.

## Icon reuse

- Before choosing or drawing an icon, check `src/games/category-icons.ts`, `src/assets/icons/hyrule.json`, and the existing source-icon helpers. Reuse an existing icon whenever it already represents the intended meaning.
- The same meaning must use the same underlying icon across navigation, lists, details, and map markers. Do not introduce a Lucide substitute, a handwritten SVG, or another icon variant for an existing meaning.
- Use `categoryIcon()` for existing categories and `pointIcon()` / `pointIconName()` for individual points. Use `mapMarkerSvg()` for their map markers. Preserve established distinctions such as ordinary chests and purple EX chests through these shared resolvers.
- Source-icon helpers must delegate to the existing category or point resolver when applicable; they must not define a parallel visual vocabulary for chests, shops, or other existing categories.
- Add an icon only for a meaning that has no suitable existing icon. A different page, layout, size, or color does not justify another icon for the same meaning.
- During implementation and UI review, verify the rendered icons across lists, details, maps, and mobile layouts against the existing design. Checking that an icon is visible or aligned is not sufficient.

## Collection route evidence

- Order route visits by the source video's episode and timestamp. Do not insert stops based on geographic proximity, catalog coverage, or a desired completion count.
- Every route objective must have a source timestamp in `src/games/collection-route/videos.json`. A timestamp alone does not establish the identity of a map point: check the filmed location and action against the stable catalog ID.
- Keep unresolved omissions out of the route until the video establishes both the visit and its location. Keep map discovery coverage independent of video-route coverage.
- The user requires every shrine-interior chest, including chests the video author skips or leaves full. For source-omitted shrine chests, use an explicit shrine-context link and place the checklist entry before shrine completion; never present that context as a filmed opening.

# Publishing

- Deploy to Netlify only when the user explicitly requests a release.
- Never deploy for a UI change, screenshot, preview, or routine verification.
- Commits and pushes are authorized during normal work. This authorization does not include creating releases or deploying.
- Create a release only when the user explicitly requests one.
- Verify UI changes using a local development or preview server.

## UI screenshots

- Use an isolated headless browser for local screenshots; do not attach to the user's interactive browser unless the task needs that session.
- Give navigation and capture explicit timeouts. After a failure, inspect the error before retrying; do not repeat a failing capture path indefinitely.
- Save each successful screenshot immediately and verify the image before replacing README assets.
- Screenshot updates do not require rerunning the full test suite or deploying the site.

## Language

- Write documentation, code comments, and developer-facing messages in English.
- Keep localized UI copy in the i18n resources; Chinese text is appropriate only for localization data and tests that verify it.

## Collection route evidence

- Order route visits by the source video's episode and timestamp. Do not insert stops based on geographic proximity, catalog coverage, or a desired completion count.
- Every route objective must have a source timestamp in `src/games/collection-route/videos.json`. A timestamp alone does not establish the identity of a map point: check the filmed location and action against the stable catalog ID.
- Keep unresolved omissions out of the route until the video establishes both the visit and its location. Keep map discovery coverage independent of video-route coverage.
- The user requires every shrine-interior chest, including chests the video author skips or leaves full. For source-omitted shrine chests, use an explicit shrine-context link and place the checklist entry before shrine completion; never present that context as a filmed opening.

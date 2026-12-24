# Family fork notes

This fork is pinned at upstream commit `bc6aaaf4` (21 Dec 2026, version 0.2.18)
and is maintained for private family use. Upstream is not followed
automatically; pull from it only on purpose.

## What this fork changes

1. **HDR phone video is tone-mapped at import** (`server/media-normalization.ts`).
   HLG / HDR10 sources are converted to SDR BT.709 when the editing proxy is
   made, and the proxy is tagged BT.709. Upstream kept HDR-coded samples in an
   8-bit proxy, which looks washed out wherever playback does not tone-map.
2. **Dependency fixes.** `npm audit fix` (non-breaking): 20 known advisories
   down to 16, both criticals cleared (Vite dev-server RCE, cross-spawn
   injection on Windows). The remaining 16 need major-version bumps of the
   Remotion and Electron build tooling, or sit in the e2b cloud-sandbox
   feature this fork does not use.
3. **Lockfile uses the official npm registry** for the three packages upstream
   resolved from a mirror (same packages; integrity hashes unchanged).
4. **`family-mashup` skill** (`family/skills/family-mashup/`): the recipe for a
   beat-cut family video, including an effects recipe (transitions, slow
   motion, beat pulse) and a neon frame / music bars / countdown overlay whose
   code is embedded in the skill file. It also mixes in photos, with slow
   pans and zooms framed around faces. Copy that folder to `~/.openchatcut/skills/`
   (Windows: `%USERPROFILE%\.openchatcut\skills\`) or use the Docker override.
5. **Skill files load on Windows** (`server/skills-files.ts`): support files
   in a custom skill are keyed with forward slashes, so `references/...`
   resolves on Windows as it does elsewhere.
6. **No automatic upstream update check** (`src/ui/upstreamUpdate.ts`): a
   source checkout no longer calls GitHub on startup. The manual button in
   Settings still works.
7. **A failed background download no longer stops the server**
   (`server/plugins/network-rejection-guard.ts`): unhandled rejections that are
   only connection failures are logged; anything else still exits as before.
8. **Photo imports are upright and leave your folder alone**
   (`server/directory-watch-image-preview.ts`): photos stored sideways (many
   portrait phone photos) get an upright copy, where before they were stretched
   on the timeline. That copy, and the reduced copy of photos over 4096 px, go
   to the app's media folder. Upstream wrote the reduced copy next to the
   original, where the app then could not find it.
9. **Transitions keep each clip's zoom and position** (`src/gl/stagedMedia.ts`):
   upstream drew both clips unzoomed for the length of a transition, so a
   zoomed photo or a rotated clip jumped to its original size and back.
10. **Overlay bars follow the music** (`src/audio/musicLevels.ts`): a new agent
   tool, `sync_graphic_to_music`, measures how loud 24 bands of the song are
   through the video and stores the result on the overlay. It runs on this
   computer and sends nothing anywhere. Run it again after moving, trimming or
   changing the volume of the music.
11. **`family-montage` skill** (`family/skills/family-montage/`): the calm
   counterpart to the mashup, for holiday, trip and birthday videos: long
   shots, dissolves, gentle photo moves, chapter titles, and real sounds let
   through the music. Install it the same way as `family-mashup`.
12. **Best moments finder** (`family/skills/family-best-moments/`): goes through a
   folder, lays the best moments out as a playable shortlist, and waits for a yes
   before anything is edited. `family-mashup` and `family-montage` use the approved
   shortlist. Install it the same way. It relies on a new agent tool, `scan_footage`
   (`src/footage/`, `server/plugins/footage-scan.ts`), which measures sharpness,
   movement, light and loudness and looks for faces. The scan runs on this
   computer; as with any edit, the AI model you use still sees the frames it
   checks. For external agents, organizing the media list
   (`manage_media_pool`) is now part of the draft being edited, not a separate live change.
13. **`family-year-review` skill** (`family/skills/family-year-review/`): one video
   through a whole year, with month titles, a fair share for each month and a
   closing run of faces. It uses `family-montage` for how shots look, so install
   both, the same way.
14. **The agent can tell when things were taken** (`server/media-date.ts`,
   `server/media-year.ts`): `browse_local_media` takes a `year` and a `month`. It
   reads camera data, then the file name, and treats the file's modified time as
   a guess. It only reads the files, and nothing leaves this computer.
15. **`docker-compose.family.yml`**: shares one host video folder read-only.

## Running it

From source (Node 24.22+):

    npm ci
    npm run dev          # then open http://localhost:5199

Set `AGENT_IMPORT_ROOTS` to the video folder before starting so the Agent can
import from it. Connect Claude Code with the endpoint and token shown in the
editor's MCP guide.

Or with Docker, see the header of `docker-compose.family.yml`.

## Safety habits

- Never start the dev server with a network host flag or publish the port
  beyond 127.0.0.1.
- Leave cloud generation, web, and social-publishing providers unconfigured
  unless you need one; they only work with keys you add.
- Originals are not changed. Imports point at the file where it is, or at a
  converted copy in the app's media folder, so do not move or delete a source
  file while a project uses it.

## Known gaps (from testing on 21 Dec 2026)

- Import re-encodes every clip at full quality and is slow without a hardware
  H.264 encoder; a batch that exceeds five minutes fails and must be retried
  in smaller batches.
- Tone-mapping adds time to import; it has not been timed on a GPU machine.
- HEIC photos do not import from a folder. Convert them to JPG first, or send
  them with the app's phone upload, which has its own HEIC conversion (not
  tested here).
- The Docker override has not been run. The skill has been run end to end by
  the built-in agent; its effects recipe was exercised tool by tool on one
  clip, not as a full agent run.

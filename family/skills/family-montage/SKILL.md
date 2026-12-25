---
name: family-montage
description: |
  Build a calm, warm family montage from a folder of phone videos and photos: long shots, soft dissolves, gentle photo moves, small chapter titles, and real voices or laughter let through the music.
  Use when the user asks for a holiday video, a birthday or trip recap, a slideshow, a memory or tribute video, or anything "calm", "slow", "gentle" or "sentimental". For a fast, beat-cut dance mix, use family-mashup instead; for a whole year, family-year-review.
---

# Family Montage

The calm counterpart to `family-mashup`. A mashup is carried by the beat; a
montage is carried by the people in it. Every shot stays long enough to be
looked at, and nothing on screen calls attention to the editing.

If the user's request could mean either, ask one question: "fast and punchy, or
slow and warm?"

## Ground rules

- Never modify, move, or delete the source videos or photos. Import them; edit the project.
- Ask before using a name, place, or date in a title. Do not guess one from a
  folder name, a file name, or what a picture seems to show.
- Music: use a track the user supplies or one generated in the project. Do not
  fetch commercial songs. Suggest something slow with a clear swell.
- Choosing the song: if the user did not name one, look in the project and in the
  folders they have added (`browse_local_media`, `kind: "audio"`). Pick one only if
  you can say why it suits this video, and check it with `analyze_music` or
  `detect_beats`. If nothing clearly fits, say what is missing and ask. Never
  settle for the closest match, a built-in sample track, or an unrequested
  generated one.
- Save a named version (`manage_versions`) before every round of changes.
- When the user gives a note about a moment, record it as a marker
  (`manage_markers`) at that frame before acting on it.

## Workflow

1. **Import and look.** If the project has a timeline named `Shortlist - approved`,
   the user has already chosen: use those moments, read as described at the end of
   the `family-best-moments` skill, and look only at them. For a folder of more than
   about 15 files with no shortlist, offer to make one with that skill first.
   Otherwise import the folder. Inspect every video across its whole
   length (`view_asset_frames`) and look at every photo. Note who is in it, where
   each face is, the pixel size, and any moment with sound worth hearing. If a
   photo fails to import it is probably HEIC; name those and carry on.
2. **Agree the shape.** Settle these with the user in one message, with a
   suggestion for each: how long, what order, title and closing words, which song.
   - Length: the length of the song, or 90 seconds to 3 minutes. Allow about 13
     shots per minute. If there is more good material than that, choose; do not
     speed up.
   - Canvas: 16:9 if it will be watched on a TV or computer, 9:16 for phones.
     When the user does not say, follow the majority of the footage and say so.
3. **Order it.** Group shots into 3 to 6 chapters and keep each together.
   - A whole year: use `family-year-review`. Holiday or trip: by day, or arriving,
     doing, winding down. Tribute: oldest to newest.
   - Phone file names often contain the date (`PXL_20260704_...`). Copies from
     chat apps often do not. When a date is unknown, ask or put the shot where it
     looks right, and list the ones you guessed.
4. **Choose shots.** Keep: a visible face, a real expression, people together,
   hands doing something, one wide shot per chapter to say where we are. Reject:
   blur, backs, near-duplicates (use one of a burst), screenshots. Try to show
   every family member the user mentions, and say if someone barely appears.
5. **Lay it out against the music** (see *Pacing*), then add photo moves,
   dissolves, sound, look, and titles in the sections below.
6. **Review before showing.** Render frames (`view_timeline_frames`, at most 8
   per call) at the first, middle, and last frame of every photo, the middle of
   every dissolve, and every title. Replace anything that fails. Then export.

## Pacing

| Shot | On screen |
| --- | --- |
| Opening shot, under the title | 6 to 8 seconds |
| Normal video or photo | 3.5 to 5 seconds |
| Group photo with many faces, or the emotional peak | 5 to 7 seconds |
| Last shot | 6 to 8 seconds, including the fade out |

- **Change shots on a strong beat, but not on every one.** Run `detect_beats` on
  the placed music clip and take `timelineDownbeatFrames`. Starting from one
  that sounds like the start of a phrase, use every second or every third entry,
  whichever gives shots of 3.5 to 5 seconds. Put cut points only on entries from
  that list; a longer shot simply skips one.
- **Ignore the BPM number.** On soft music it is often double the real tempo, so
  the listed downbeats may be half bars. Choosing by seconds, as above, works
  either way.
- If it finds no steady beat (`bpm: 0`, common with solo piano or rubato
  strings), use even 4.5 second shots and move the changes to where the music
  audibly shifts, using `analyze_music` sections if they are available.
- **Follow the swell.** A calm song still has a fullest part, usually about two
  thirds of the way in. Put the best moment there: everyone together, the
  biggest laugh. Do not cut faster there; hold it longer.
- Mix videos and photos. Up to three photos in a row is fine here. After a run of
  photos, use a video so the piece breathes.

## Videos

- **Play at normal speed or at half speed, never faster.** Half speed suits
  walking, running, spinning, waves, and snow. It does not suit talking, and it
  makes the original sound unusable.
- **To place a half-speed shot in a slot of `N` frames:** add it with
  `sourceDurationInFrames` = `N / 2` rounded **down**, update it with
  `speed: 0.5`, then, if `N` is odd, set `durationInFrames: N`. If the slowed
  clip would run into the next one by even a single frame, the speed change is
  dropped although the tool answers `ok`. Read the timeline afterwards and check
  every slot is exactly filled.
- **Leave spare footage at both ends.** A dissolve plays the clip for half its
  length before and after the slot. Start at least 20 source frames in and stop
  at least 20 before the end, or the picture freezes during the dissolve. Look
  at that spare footage too: a blur, a bystander, or a title baked into the clip
  will show through.
- Clips whose shape does not match the canvas: use `backgroundFill: true` on
  the bottom video track (V1) rather than cropping people out. Fill the frame
  only when every face survives it.
- A clip filmed sideways has no rotation flag; rotate it 90 degrees and scale to
  fill.

## Photos

Every photo moves, slowly. A still one looks like the video froze; a fast one
looks like an advert.

**Framing.** A photo is first fitted inside the canvas. From canvas `W x H` and
photo `w x h`: `r = min(W/w, H/h)`, `p = w*r/W`, `q = h*r/H`, and the scale that
fills the canvas is `F = 1 / min(p, q)`. To place a face whose centre is `fx, fy`
(0 to 1 from the photo's top left) at scale `S`:

- `x = (0.5 - fx) * 100 * S * p`, limited to plus or minus `50 * (S*p - 1)`
- `y = (0.42 - 0.5) * 100 + (0.5 - fy) * 100 * S * q`, limited to plus or minus
  `50 * (S*q - 1)`

If a limit is negative, use 0. `x` and `y` are percentages of the canvas.

| Photo | Move | Scale, start to end |
| --- | --- | --- |
| One or two people close together | Push in | `1.02*F` to `1.10*F` |
| A place with someone in it | Pull out | `1.10*F` to `1.02*F` |
| People too spread out to fit when filled | Pan from face to face | `1.03*F` throughout |
| Group, a face the crop would lose, or a photo that would look soft (`r*F` above about 1.3) | Whole photo on a blurred copy of itself (`backgroundFill: true`, V1 only) | `1.0` to `1.06`, no `x` or `y` |

- Set `keyframes` for `scale`, `x`, and `y` with one key at frame 0 and one on the
  last frame (duration minus 1), all with `easing: easeInOut`. Work out `x` and
  `y` separately for each end. Keys outside the clip are not kept, so the photo
  holds still during a dissolve; `easeInOut` brings it to rest there first, where
  `linear` would visibly stop.
- Alternate push in and pull out. Never use a beat pulse, shake, or spin.

## Dissolves

Add a transition at each cut (`edit_item` adds, `type: transition`,
`incomingItemId` = the shot being cut *to*):

| Where | Transition | `durationInFrames` at 30 fps |
| --- | --- | --- |
| Between shots in a chapter | `builtin:tr-cross-dissolve` | 24 |
| Into a new chapter | `builtin:tr-dip-to-black`, or a longer cross dissolve | 36 |

- Two shots of the same scene: use a plain cut, or put another shot between
  them. Dissolving between near-identical pictures looks like a glitch.
- Nothing else from the transitions or effects library: no flash, whip pan,
  glitch, shake, colour split, neon frame, or music bars.

**Opening and closing fades.** Where nothing covers the canvas, the export shows
a dark checkerboard, not black. So do not fade the first or last clip itself. Put
a black `solid` on the top video track over the first 30 frames and another over
the last 60, and animate its `opacity` keyframes (1 to 0 at the start; 0 to 1 at
the end, reaching 1 five frames early). For the same reason, leave no gaps
between shots.

## Sound

The music carries it, but one to four real sounds (a laugh, "happy birthday", a
first word) are what people remember. Offer this; never add speech the user has
not heard about.

- Mute every other clip (`volume: 0`).
- For a kept sound, play the clip at normal speed and hold it until the phrase
  finishes, even past the next strong beat.
- Lower the music under it with `volume` keyframes on the music clip: normal
  level, down to about a quarter over 15 frames before the sound starts, back up
  over 30 frames after it ends. Key frames count from the start of the music clip.
- Ease the clip's own sound in and out with `volume` keyframes too.
  `fadeInSeconds` on a video fades the picture as well.
- End the music with `fadeOutSeconds: 3`, or let the song reach its own ending
  and make the last shot finish with it.

## Look

Footage from many days and phones looks patchy side by side.

1. Run `auto_grade` with `action: analyze` and correct only clips that are clearly
   too dark or off-colour.
2. Add one look to **every** video and photo, at low strength:
   `builtin:look-warm` with `propertyOverrides: {"intensity": 0.35}`. Skip it if
   the pictures are already warm (evening lamp light), and lower it if skin turns
   orange. Black and white (`builtin:look-mono`) only if the user asks.

## Titles

Plain text clips (`type: text`) on their own video track above the footage. The
default font is bundled with the app, so it cannot fail to load.

Sizes are for a canvas 1080 pixels on its shorter side.

| Title | `fontSize` | On screen |
| --- | --- | --- |
| Opening | 130 to 150 | 4 to 5 seconds, starting after the fade from black |
| Chapter ("Summer", "The beach") | 72 | 2.5 to 3 seconds, starting once the dissolve has finished |
| Closing | 100 to 110 | 4 to 5 seconds, gone before the fade to black ends |

- `fontWeight: 500`, white, then update with `fadeInSeconds: 0.8`,
  `fadeOutSeconds: 0.8`, and `transform: {"y": 28}` (opening, closing) or
  `{"y": 34}` (chapter) to sit in the lower third.
- A title never covers a face. If the lower third has one, move the title or
  choose another shot.
- Chapter titles are one to three words. If the order already tells the story,
  leave them out.

## Tool quirks worth knowing

- A track must exist before anything is placed on it, including the first audio
  track. `edit_track` takes its settings as a JSON *string* in the `json` field.
- One bad entry in an `edit_item` call rejects the whole call. Read the error, fix
  that entry, and send all of them again.
- Assets imported inside a draft disappear if that draft is discarded.

## What to tell the user

- Which videos and photos were left out and why, and who appears least.
- Any date, order, or canvas shape you guessed.
- What was checked on stills, versus what only they can judge by watching with
  sound: whether the pace feels right, whether the music fits, and whether the
  voices are clear over it.

## Common corrections and what they mean

- "Too slow" or "it drags": usually too many similar shots. Remove some before
  shortening the rest.
- "Too fast": remove shots and hold the others longer; do not stretch the video
  past the song.
- "Make it more emotional": hold faces longer, let one real sound through, and
  check that the best moment is on the swell. Do not add effects.
- "You missed ...": swap it in for the weakest shot in the same chapter, so the
  timing after it stays put.

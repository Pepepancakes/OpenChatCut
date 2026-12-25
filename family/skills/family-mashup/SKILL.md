---
name: family-mashup
description: |
  Build a short music-driven mashup from a folder of family phone videos and photos (kids dancing, playing, events).
  Use when the user asks for a family mashup, a dance mix, a highlight video of a child, to add photos to a mix, or "make a video from this folder". For something calm, such as a holiday montage, use family-montage instead; for a whole year, family-year-review.
---

# Family Mashup

A recipe for turning a folder of casual phone clips and photos into one finished, beat-cut
video with a title, a build-up, and an ending. It encodes what worked on the
first family dance mix and the corrections the family asked for afterwards.

Cut placement follows `beat-sync-montage`; music analysis follows
`music-intelligence`. Load those when you reach those steps. This skill decides
what a *family* video needs on top of them.

## Ground rules

- Never modify, move, or delete the source videos or photos. Import them; edit the project.
- Ask before using a name in a title. Do not guess it from a folder name.
- Music: use a track the user supplies or one generated in the project. Do not
  fetch commercial songs.
- Choosing the song: if the user did not name one, look in the project and in the
  folders they have added (`browse_local_media`, `kind: "audio"`). Pick one only if
  you can say why it suits this video, and check it with `analyze_music` or
  `detect_beats`. If nothing clearly fits, say what is missing and ask. Never
  settle for the closest match, a built-in sample track, or an unrequested
  generated one.
- Save a named version (`manage_versions`) before every round of changes, so
  "go back to the last one" is always possible.
- When the user gives a note about a moment, record it as a marker
  (`manage_markers`) at that frame before acting on it.

## Workflow

1. **Import and look.** If the project has a timeline named `Shortlist - approved`,
   the user has already chosen: use those moments, read as described at the end of
   the `family-best-moments` skill, and look only at them. For a folder of more than
   about 15 files with no shortlist, offer to make one with that skill first.
   Otherwise import the folder. For every clip, inspect source frames
   (`view_asset_frames`) across its whole length before choosing anything.
   Note per clip: orientation, who is in it, and the two or three best moments.
   Look at every photo too, and note its pixel size, how many people are in it,
   and roughly where each face is (see *Photos*). If a photo fails to import,
   it is probably HEIC; tell the user which ones and carry on without them.
2. **Fix orientation first.** A clip filmed sideways has no rotation flag; rotate
   it 90° and scale to fill. Mixed portrait/landscape: pick the majority as the
   canvas (usually 9:16 for phone footage) and tell the user which you chose.
3. **Select moments, not clips.** Keep a moment only if the subject's face is
   visible, the action is readable, and they stay in frame for the whole cut.
   Reject: backs to camera, a blur of clothing, the subject tiny or leaving frame.
4. **Lay out the structure against the music** (sections from the music analysis):
   - *Intro* — two or three slow, calm shots under the title. Keep the title off
     the subject's face (lower third, over legs or floor).
   - *First drop* — the strongest wide action shot on the first downbeat, then
     cuts every two to four beats.
   - *Breakdown* — slower shots, a held close-up. If there is a countdown, it
     sits in the last three beats here, over a calm shot.
   - *Second drop* — the "payoff" clip lands **on** the drop, immediately after
     the countdown, not under it. Trim its start so the peak of the action (a
     jump, a fist pump, arms up) is the first thing seen. Then faster cuts,
     including a short run of one-beat cuts.
   - *Outro* — one confident shot facing the camera, then an end card over a
     close-up.
5. **Variety.** Alternate outfits/days and wide/close shots. Do not reuse a
   moment. Use a gimmick shot (spinning camera, upside-down) at most once and
   for at most three beats.
6. **Effects and transitions.** Mute source audio under the music, then follow
   the *Effects recipe* below. A family mashup with only hard cuts reads as
   unfinished; one with an effect on every cut reads as a template.
7. **Review before showing.** Render timeline frames at every cut
   (`view_timeline_frames` with `cuts`) and check each shot against step 3.
   For each photo, also check its first, middle, and last frame.
   Replace anything that fails. Then export.

## Photos

Mix photos in whenever the folder has usable ones, unless the user asked for
video only. A photo in a mashup always moves; a still one looks like the video
froze.

**Choosing.** Same test as step 3: face visible, sharp, readable at a glance.
From a burst of near-identical shots, use one. Skip screenshots and documents.

**Where they go.** Video carries the action, photos carry the faces.

| Section | Photo use | Time on screen |
| --- | --- | --- |
| Intro, breakdown, outro | Slow push in, pull out, or pan | 4 to 8 beats |
| Drops | Beat pulse, no slow move | 2 beats |
| One-beat run in the second drop | A burst of 3 to 6 photos | 1 beat each |

- Default to about one photo for every two video clips. Follow the user if they
  want more. If there are many more photos than clips, say so and ask.
- Outside a burst, never place more than two photos in a row.
- The shot that lands on a drop is a video clip with real action, unless the
  user names a photo as the best moment.
- Do not put a photo under the countdown; it needs something that moves.

**Framing.** A photo is first fitted inside the canvas, so most need scaling up
to fill it. From canvas `W x H` and photo `w x h`:

- `r = min(W/w, H/h)`, `p = w*r/W`, `q = h*r/H`. The larger of `p` and `q` is 1.
- Fill scale `F = 1 / min(p, q)`. Below it, empty bars show.

| Photo | F on 9:16 | F on 16:9 |
| --- | --- | --- |
| Portrait 3:4 | 1.34 | 2.37 |
| Landscape 4:3 | 2.37 | 1.34 |
| Portrait 9:16 | 1.0 | 3.17 |
| Landscape 16:9 | 3.17 | 1.0 |

To put a face at the right place, take its centre as `fx, fy` (0 to 1 from the
photo's top left). At scale `S`:

- `x = (0.5 - fx) * 100 * S * p`, limited to plus or minus `50 * (S*p - 1)`
- `y = (0.42 - 0.5) * 100 + (0.5 - fy) * 100 * S * q`, limited to plus or minus
  `50 * (S*q - 1)`

The limits stop the edge of the photo from showing; if one is negative, use 0.
`x` and `y` are percentages of the canvas, as `edit_item` expects.

**Pick a move by what is in the photo.** Each is a `keyframes` update on the
photo's clip (`type: image`), with one key at frame 0 and one on its last frame
(duration minus 1). Work out `x` and `y` separately for each end, and use the
same easing for `scale`, `x`, and `y` or an edge can show midway.

| Photo | Move | Scale | Easing |
| --- | --- | --- | --- |
| One person | Push in on the face | `1.02*F` to `1.14*F` | `linear` |
| One person, wide scene worth seeing | Pull out from the face | `1.15*F` to `1.02*F` | `linear` |
| Two or more, too spread out to fit when filled | Pan from one face to another | `1.03*F` at both ends | `easeInOut` |
| Group, or any face the crop would lose | Whole photo on a blurred copy of itself | `1.0` to `1.08`, no `x` or `y` | `linear` |

- The last one needs `backgroundFill: true` on the clip, which only works on the
  bottom video track (V1). It is the safe choice when unsure.
- A pan starts and ends on a face. Never pan in from empty background.
- Alternate the direction from one photo to the next.
- If filling enlarges the photo past its real pixels (`r * F` above about 1.3),
  it will look soft. Use the blurred background instead.

Example, a 3072x4080 portrait photo on a 1080x1920 canvas with the face at
(0.5, 0.38), held for 57 frames:

```json
{ "type": "image", "itemId": "...", "keyframes": {
  "scale": [{ "frame": 0, "value": 1.365, "easing": "linear" }, { "frame": 56, "value": 1.526 }],
  "x": [{ "frame": 0, "value": 0, "easing": "linear" }, { "frame": 56, "value": 0 }],
  "y": [{ "frame": 0, "value": 1.0, "easing": "linear" }, { "frame": 56, "value": 5.68 }] } }
```

**On drops.** Frame the photo at scale `F` with fixed `x` and `y`, and make the
beat pulse relative to it: `1.08*F` back to `F`, not `1.08` back to `1.0`. Skip
the pulse when a face is close to the top or bottom edge, because the pop crops
it.

Transitions work on photos as they do on clips. `speed` does not apply to them.

## Effects recipe

Everything here uses built-in library items and clip properties; nothing needs
a cloud service. Look items up with `browse_library` (`category: transitions`
or `fx`, with `query: builtin` to list them) if an id below is rejected.

**Transitions** (`edit_item` adds, `type: transition`, `incomingItemId` = the
shot being cut *to*):

| Where | Transition | `durationInFrames` |
| --- | --- | --- |
| Into the first shot of each drop | `builtin:tr-flash` | 8 |
| Between intro shots, and between breakdown shots | `builtin:tr-cross-dissolve` | 12 |
| Roughly every fourth cut inside a drop, where the subject moves sideways | `builtin:tr-whip-pan` | 8 |
| Once or twice in the second drop | `builtin:tr-glitch-cut` or `builtin:tr-impact-shake` | 6 |

Leave the remaining cuts hard. Keep drop transitions at 8 frames or fewer so
the cut still reads on the beat.

**Slow motion.** Intro and breakdown shots play at half speed: add the clip
with a source window half as long as its slot, rounded down, then update it with
`speed: 0.5` (speed retimes the clip's duration). If the result would overlap
the next clip, the speed change is dropped even though the tool answers `ok`, so
check the timeline afterwards.

**Beat pulse.** On drop shots only, add `scale` keyframes that pop on each
beat: `1.08` (easing `easeOut`) at the beat frame, back to `1.0` nine frames
later. Keyframe frames are item-local, so the first beat of a clip that starts
on a beat is frame 0. One beat is `fps * 60 / bpm` frames. Photos need
different values; see *On drops* under *Photos*.

**Colour split.** `builtin:fx-rgb-split` (`type: effect`, `targetItemId`) on the
shots in the one-beat run, and nowhere else.

**Overlay: neon frame, music bars, countdown.** The code and its editable
properties are in the *Overlay source* appendix at the end of this file. It is
a transparent 1080x1920 motion graphic. Use it as written; do not rewrite it.

1. Create it with `create_motion_graphic_from_code` (`code` = the JSX block,
   `properties` = the JSON block, `width: 1080`, `height: 1920`, duration = the
   whole video). **Do this before `begin_edit_session`.** It acts on the live project,
   and doing it mid-draft can orphan the draft; if that happens, call
   `recover_edit_session` with `action: discard` and redo the draft.
2. Set `bpm` from `detect_beats`, `beatOffsetSeconds` to the time of the first
   beat, and `countdownAtSeconds` to three beats before the second drop
   (`-1` turns the countdown off).
3. Create a video track above the footage (`edit_track`, `action: create`,
   `json` as a string: `"{\"trackType\":\"video\"}"`), then place the asset
   there from frame 0 (`type: motion-graphic`).
4. Call `sync_graphic_to_music` with `graphicItemId` = the placed overlay and
   `musicItemIds` = every clip of the song. The bars then follow the sound, bass
   on the left and treble on the right. Do this last: **call it again** whenever
   the music or the overlay is moved, trimmed, or changed in volume, or the bars
   will be out of step. Without it they only pulse on the beat at random heights.
   To check it, render one frame on a loud beat and one in a quiet part; the
   bars must differ clearly.
   The tool refuses an overlay made from an older version of this source; create
   a new one, copy the old one's property values, and replace it.
5. For a different canvas shape, change the width and height and check the
   result; the layout is percentage-based but was only tested at 9:16.

The countdown digits sit in the top of the frame. Use a calm shot under them
whose subject is in the lower two thirds.

**Checks.** No effect, digit, or bar may cover a face. Render frames on and
just after each transition (`view_timeline_frames`, at most 8 frames per call).
If the render fails with a font error, the machine could not reach Google
Fonts for the countdown font; pick a bundled family with `search_fonts`.

## Tool quirks worth knowing

- A track must exist before anything is placed on it. Text or clips aimed at a
  missing track are placed somewhere else without an error.
- Assets imported inside a draft disappear if that draft is discarded.
- `edit_track` takes its settings as a JSON *string* in the `json` field.

## What to tell the user

- Which clips and photos were left out and why.
- Any assumption made (canvas shape, title text, music choice).
- What was checked on stills versus what only they can judge (pacing, whether
  the music fits, whether the overlay bars feel in time).

## Common corrections and what they mean

- "Put clip X at the countdown" — usually means X should hit on the drop right
  **after** the countdown. Confirm if unclear.
- "Almost" after a timing change — nudge by frames, do not restructure.
- "Review it yourself and improve it" — do step 7 properly, list what you found,
  then fix it; keep the parts the user already approved (lock those clips).

## Overlay source

`code` for `create_motion_graphic_from_code`:

```jsx
const Component = ({ item }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const props = item.props || {};
  const bpm = props.bpm;
  const beatOffsetSeconds = props.beatOffsetSeconds;
  const accentColor = props.accentColor;
  const secondaryColor = props.secondaryColor;
  const showBars = props.showBars;
  const countdownAtSeconds = props.countdownAtSeconds;
  const fontFamily = props.fontFamily;

  const beatSeconds = 60 / bpm;
  const seconds = frame / fps - beatOffsetSeconds;
  const beatPosition = Math.max(0, seconds / beatSeconds);
  const beatIndex = Math.floor(beatPosition);
  const phase = beatPosition - beatIndex;
  const pulse = seconds < 0 ? 0 : Math.exp(-phase * 5);

  const rootStyle = {
    position: "absolute",
    inset: 0,
    backgroundColor: "transparent",
    overflow: "hidden",
  };

  const frameOpacity = 0.35 + 0.65 * pulse;
  const glow = 10 + 26 * pulse;
  const frameStyle = {
    position: "absolute",
    left: "3%",
    right: "3%",
    top: "1.8%",
    bottom: "1.8%",
    border: "4px solid " + accentColor,
    borderRadius: 6,
    opacity: frameOpacity,
    boxShadow: "0 0 " + glow + "px " + accentColor + ", inset 0 0 " + glow + "px " + accentColor,
  };

  const cornerLength = 96;
  const cornerBase = { position: "absolute", width: cornerLength, height: cornerLength, borderColor: "#ffffff", borderStyle: "solid", borderWidth: 0 };
  const corners = [
    { ...cornerBase, left: "3%", top: "1.8%", borderLeftWidth: 7, borderTopWidth: 7 },
    { ...cornerBase, right: "3%", top: "1.8%", borderRightWidth: 7, borderTopWidth: 7 },
    { ...cornerBase, left: "3%", bottom: "1.8%", borderLeftWidth: 7, borderBottomWidth: 7 },
    { ...cornerBase, right: "3%", bottom: "1.8%", borderRightWidth: 7, borderBottomWidth: 7 },
  ];
  const cornerNodes = corners.map((style, index) => <div key={"corner-" + index} style={style} />);

  // musicLevels is written by sync_graphic_to_music: "v1:bands:rate:" and then one
  // character per band and step, bass first. Without it the bars pulse on the beat.
  const levelChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const levelParts = String(props.musicLevels || "").split(":");
  const hasLevels = levelParts.length === 4 && levelParts[0] === "v1";
  const levelRate = hasLevels ? Number(levelParts[2]) : 0;
  const levelData = hasLevels ? levelParts[3] : "";
  const barCount = hasLevels ? Number(levelParts[1]) : 24;
  const levelPosition = (frame / fps) * levelRate;
  const levelStep = Math.floor(levelPosition + 0.001);
  const levelBlend = Math.max(0, levelPosition - levelStep);
  const levelAt = (step, k) => Math.max(0, levelChars.indexOf(levelData.charAt(step * barCount + k) || "A")) / 63;

  const barNodes = [];
  for (let k = 0; k < barCount; k += 1) {
    const beatLevel = (0.25 + 0.75 * random("bar-" + beatIndex + "-" + k)) * (1 - 0.45 * (k / (barCount - 1))) * (0.3 + 0.7 * pulse);
    const musicLevel = levelAt(levelStep, k) * (1 - levelBlend) + levelAt(levelStep + 1, k) * levelBlend;
    const barHeight = 14 + 210 * (hasLevels ? musicLevel : beatLevel);
    const mix = k / (barCount - 1);
    const barColor = interpolateColors(mix, [0, 1], [accentColor, secondaryColor]);
    const barStyle = {
      flex: 1,
      height: barHeight,
      backgroundColor: barColor,
      borderRadius: 3,
      boxShadow: "0 0 14px " + barColor,
    };
    barNodes.push(<div key={"bar-" + k} style={barStyle} />);
  }
  const barsStyle = {
    position: "absolute",
    left: "8%",
    right: "8%",
    bottom: "5%",
    height: 240,
    display: showBars ? "flex" : "none",
    alignItems: "flex-end",
    gap: 12,
    opacity: 0.9,
  };

  const countdownElapsed = frame / fps - countdownAtSeconds;
  const countdownStep = Math.floor(countdownElapsed / beatSeconds);
  const countdownActive = countdownAtSeconds >= 0 && countdownElapsed >= 0 && countdownStep < 3;
  const countdownPhase = countdownActive ? countdownElapsed / beatSeconds - countdownStep : 0;
  const countdownDigit = countdownActive ? String(3 - countdownStep) : "";
  const countdownScale = interpolate(countdownPhase, [0, 0.5, 1], [1.3, 1, 0.94], { extrapolateRight: "clamp" });
  const countdownOpacity = interpolate(countdownPhase, [0, 0.55, 1], [1, 1, 0], { extrapolateRight: "clamp" });
  const countdownStyle = {
    position: "absolute",
    left: 0,
    right: 0,
    top: "9%",
    textAlign: "center",
    fontFamily: fontFamily,
    fontSize: 420,
    lineHeight: 1,
    color: "#ffffff",
    opacity: countdownActive ? countdownOpacity : 0,
    transform: "scale(" + countdownScale + ")",
    textShadow: "0 0 40px " + secondaryColor + ", 0 0 90px " + secondaryColor,
  };

  return (
    <div style={rootStyle}>
      <div style={frameStyle} />
      {cornerNodes}
      <div style={barsStyle}>{barNodes}</div>
      <div style={countdownStyle}>{countdownDigit}</div>
    </div>
  );
};
```

`properties` for the same call:

```json
[
  { "key": "bpm", "label": "Music BPM", "type": "number", "defaultValue": 128 },
  { "key": "beatOffsetSeconds", "label": "First beat at (seconds)", "type": "number", "defaultValue": 0 },
  { "key": "accentColor", "label": "Accent colour", "type": "color", "defaultValue": "#00E5FF" },
  { "key": "secondaryColor", "label": "Second colour", "type": "color", "defaultValue": "#FF2BD6" },
  { "key": "showBars", "label": "Show music bars", "type": "boolean", "defaultValue": true },
  { "key": "countdownAtSeconds", "label": "3-2-1 countdown starts at (seconds, -1 = off)", "type": "number", "defaultValue": -1 },
  { "key": "fontFamily", "label": "Countdown font", "type": "font", "defaultValue": "Anton" }
]
```

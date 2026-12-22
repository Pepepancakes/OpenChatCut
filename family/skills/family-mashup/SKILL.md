---
name: family-mashup
description: |
  Build a short music-driven mashup from a folder of family phone videos (kids dancing, playing, events).
  Use when the user asks for a family mashup, a dance mix, a highlight video of a child, or "make a video from this folder".
---

# Family Mashup

A recipe for turning a folder of casual phone clips into one finished, beat-cut
video with a title, a build-up, and an ending. It encodes what worked on the
first family dance mix and the corrections the family asked for afterwards.

Cut placement follows `beat-sync-montage`; music analysis follows
`music-intelligence`. Load those when you reach those steps. This skill decides
what a *family* video needs on top of them.

## Ground rules

- Never modify, move, or delete the source videos. Import them; edit the project.
- Ask before using a name in a title. Do not guess it from a folder name.
- Music: use a track the user supplies or one generated in the project. Do not
  fetch commercial songs.
- Save a named version (`manage_versions`) before every round of changes, so
  "go back to the last one" is always possible.
- When the user gives a note about a moment, record it as a marker
  (`manage_markers`) at that frame before acting on it.

## Workflow

1. **Import and look.** Import the folder. For every clip, inspect source frames
   (`view_asset_frames`) across its whole length before choosing anything.
   Note per clip: orientation, who is in it, and the two or three best moments.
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
   Replace anything that fails. Then export.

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
with a source window half as long as its slot, then update it with
`speed: 0.5` (speed retimes the clip's duration).

**Beat pulse.** On drop shots only, add `scale` keyframes that pop on each
beat: `1.08` (easing `easeOut`) at the beat frame, back to `1.0` nine frames
later. Keyframe frames are item-local, so the first beat of a clip that starts
on a beat is frame 0. One beat is `fps * 60 / bpm` frames.

**Colour split.** `builtin:fx-rgb-split` (`type: effect`, `targetItemId`) on the
shots in the one-beat run, and nowhere else.

**Overlay: neon frame, beat bars, countdown.** The code and its editable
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
4. For a different canvas shape, change the width and height and check the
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

- Which clips were left out and why.
- Any assumption made (canvas shape, title text, music choice).
- What was checked on stills versus what only they can judge (pacing, whether
  the music fits).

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

  const barCount = 24;
  const barNodes = [];
  for (let k = 0; k < barCount; k += 1) {
    const level = 0.25 + 0.75 * random("bar-" + beatIndex + "-" + k);
    const lowBias = 1 - 0.45 * (k / (barCount - 1));
    const barHeight = 14 + 210 * level * lowBias * (0.3 + 0.7 * pulse);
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
  { "key": "showBars", "label": "Show beat bars", "type": "boolean", "defaultValue": true },
  { "key": "countdownAtSeconds", "label": "3-2-1 countdown starts at (seconds, -1 = off)", "type": "number", "defaultValue": -1 },
  { "key": "fontFamily", "label": "Countdown font", "type": "font", "defaultValue": "Anton" }
]
```

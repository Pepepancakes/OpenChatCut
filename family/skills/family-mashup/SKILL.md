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
6. **Effects, sparingly.** Mute source audio under the music. Mark section
   changes with a flash or a quick zoom if the library has them; otherwise use
   hard cuts on the beat. No effect should cover a face.
7. **Review before showing.** Render timeline frames at every cut
   (`view_timeline_frames` with `cuts`) and check each shot against step 3.
   Replace anything that fails. Then export.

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

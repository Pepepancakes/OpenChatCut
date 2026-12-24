---
name: family-best-moments
description: |
  Go through a folder of family videos and photos, find the clearest, funniest and liveliest moments, and lay them out as a playable shortlist for the user to approve before anything is edited.
  Use when the user asks to find the best clips or moments, sort through a folder, make a shortlist, or pick what to use. Also use it first when a mashup, montage or year in review starts from more than about 15 files.
---

# Family Best Moments

Choosing is the slowest part of a family video. This skill does the first pass and
leaves the decision to the user: they watch a short timeline of picks, delete what
they do not like, and say yes. No video is made here.

`scan_footage` measures every file and says where to look. It knows sharp from
blurred and lively from still. It does not know a first step from a stumble, so
look at every pick yourself, and never shortlist from the numbers alone.

## Ground rules

- Never change, move, rename, or delete the user's files. "Set aside" only means a
  folder in the app's media list.
- Do not start the edit until the user has approved the shortlist.
- Do not use a name for anyone unless the user gave it. "The older boy" is fine.
- Save a named version (`manage_versions`) before building a shortlist, and again
  before changing one the user has seen.

## Workflow

1. **Import and scan.** Import the folder, then call `scan_footage` with no
   `assetIds`. While it answers `done: false`, call it again with the same
   arguments. Page through the whole ranking with `nextOffset`. Name any file that
   failed to import (usually HEIC photos) or to scan, and carry on.
2. **Sort by the numbers, loosely.**
   - Probable rejects: flagged `blurry`, `dark` or `overexposed`, or `sameAs`
     something better.
   - Everything else is worth a look, best score first. Compare videos with videos
     and photos with photos.
   - For a very large folder, stop looking once you have about twice the picks you
     need, but look at something from every day or event. Say how many files you did
     not look at.
3. **Look.** For each video moment, call `view_asset_frames` with `fromSeconds` and
   `toSeconds` from the scan. Look at each photo once. Also:
   - Glance at the probable rejects as a sheet each. A blurred clip of a first bike
     ride stays in; the user would want to know about it.
   - `faces: "none found"` is weak evidence. Small, turned, or laughing faces are
     missed. Decide from the picture.
   - A clip longer than about 20 seconds can hide a good moment that is not lively
     or loud. Check a sheet of the whole clip too.
4. **Listen where it matters.** A `sound` score above 40 means something rose well
   above the clip's usual level: a laugh, a cheer, or a door. Find out which with
   `review_timeline_team` (`listen`) or a transcript, if one is available. If you
   could not listen, write "check sound", not "laughing".
5. **Choose and rate** (see *What makes a pick*).
6. **Build the shortlist** (see *The shortlist*).
7. **Hand it over** (see *What to tell the user*) and wait.
8. **Take the answer** (see *When the user answers*).

## What makes a pick

Keep a moment if you can say in a few words what happens in it. "Nice clip" is not a
reason; "jumps off the step, arms up" is.

| Rating | Meaning |
| --- | --- |
| 5 | People will ask to see it again. A few per folder. |
| 4 | Clear, a real expression or real action |
| 3 | Good support: shows the place, the group, or what happened next |
| 2 | Weak, kept only because nothing else shows that person or event |
| 1 | Do not shortlist, unless the user asks for it |

- Reject backs to the camera, a subject who leaves the frame, screenshots,
  documents, and accidental clips of floors and pockets.
- Of a burst, or several tries at the same thing, keep the best one.
- **Spread them out.** Try to include every person the user mentioned and every day
  or event in the folder. If one event has most of the best moments, keep its best
  few and say so.
- **How many.** If the user said what video it is for: about twice as many as it
  needs, which is roughly 25 picks per minute of a calm montage and 50 per minute of
  a fast mashup. Otherwise 20 to 40, or fewer if the folder is small. A short honest
  list beats a padded one.
- **Trim to the moment.** Start just before the action and end just after it, 2 to 6
  seconds, longer if someone is talking. Leave a little footage unused at both ends of
  the file when you can, because dissolves need it.

## The shortlist

It lives in the project so the user can play it and later skills can read it. Keep
to this form exactly; other skills depend on it.

**Timeline.** Create one with `manage_timelines`, named exactly
`Shortlist - to review`, in the shape most of the footage has. If a shortlist
already exists, ask whether to add to it or start again. Do not touch any other
timeline.

**Clips.** On V1, one clip per pick, best rating first, end to end with no gaps.

- Video: `{type: "video", assetId, track: "V1", fromFrame, sourceStartFrame,
  sourceDurationInFrames}`. The scan gives both source values in project frames.
  Keep the original sound on.
- Photo: `{type: "image", assetId, track: "V1", fromFrame,
  durationInFrames}`, 2 seconds.
- No effects, transitions, titles, or music.

**Notes.** One marker per clip (`manage_markers`, `scope: "project"` **and** the
clip's `itemId`, `fromFrame` = the clip's first frame), with the note below. The app
shows it as a coloured flag above the clip, and the user can point at it to read why
the clip was picked. With `scope: "item"` nothing would show.

```
rating | kind | what happens | sound | peak
```

- `kind`: `action`, `funny`, `face`, `group`, `place`, or `sound`, whichever is the
  main reason to keep it.
- `sound`: what is worth hearing, `check sound`, or `no sound`.
- `peak`: the time in the original file of the instant that should land on a beat,
  as `peak 12.4s`. Use `peakSeconds` from the scan unless you saw a better one. For
  a photo, the main face's position as `face 0.42,0.37`, or `no face`.

Examples: `5 | action | jumps off the step, arms up | laughing | peak 12.4s` and
`4 | face | grinning at the cake | no sound | face 0.42,0.37`.

Colour the marker `green` for 5, `blue` for 3 and 4, `yellow` for 2.

**Set aside.** Create the media folder `Set aside` under `Master` and move there the
files with nothing on the shortlist that you looked at and turned down. Leave files
you did not look at where they are.

**Check it.** Read the timeline back: the number of clips and markers match, every
marker's `itemId` is on the timeline, and there are no gaps. Then look at one frame of
each video pick with `view_timeline_frames`, 8 at a time.

## What to tell the user

Keep it short, and lead with what they need to do:

1. Play the `Shortlist - to review` timeline. Pointing at the flag above a clip shows
   why it was picked. Delete any clip they do not want, or name it in a message. Say "looks good" when happy.
2. The top three to five picks, each in a few words.
3. What was set aside, grouped by reason with counts ("9 blurry, 14 near-copies, 3 of
   the floor"), and by name only the ones they might miss.
4. Anyone or any day that barely appears.
5. What you judged only from stills, and which sounds they need to check by ear.

## When the user answers

- **"Bring back ..."**: move the file out of `Set aside` and add it like any pick.
- **"More of ..."**: scan those files again with a higher `perClip`.
- **Deleted clips** are picks they turned down. Deleting a clip leaves its marker
  behind and may leave a gap.
- **"Looks good"**: tidy, then rename.
  1. Read the timeline again; the user may have trimmed or reordered clips. Keep
     their changes, including their order.
  2. Delete markers whose clip is gone. Close any gaps. Move each remaining marker to
     the first frame of its clip.
  3. Rename the timeline to `Shortlist - approved`. If an older approved one exists,
     rename that `Shortlist - approved (old)` first.
  4. Save a named version, then offer the edit: `family-mashup` for fast and punchy,
     `family-montage` for slow and warm.

Silence is not approval, and neither is an answer about something else.

## For skills that use the shortlist

- Look for a timeline named `Shortlist - approved` (`manage_timelines` with
  `action: list`). If there is only `Shortlist - to review`, the user has not
  approved it; ask.
- Read it without switching to it: `read_project` with `view: "timeline"` and its
  `timelineId`, and `manage_markers` with `action: list` and the same `timelineId`.
  Match markers to clips by `itemId`, not by position.
- `sourceStartFrame` and `sourceDurationInFrames` are the approved part of the file. A
  shot may use less of it. Go outside it only for the few frames a dissolve needs.
- Build the video on its own timeline. Leave the shortlist as it is, so the user can
  come back to it.
- Anything not on the approved list needs the user's word before it is used.

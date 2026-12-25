---
name: family-year-review
description: |
  Build a family year in review: one video that goes month by month through a year of phone videos and photos, with month titles, a fair share for every month, and a closing run of faces.
  Use when the user asks for a year in review, a year recap, a "best of 2026", a New Year video, or a video of the whole year. For one trip, holiday or party, use family-montage. For a beat-cut dance mix, use family-mashup.
---

# Family Year in Review

Two things make a year different from any other family video: there is far too
much material, and it is lopsided. One trip can hold more photos than the other
eleven months together. This skill decides **what gets in and in what order**.

How each shot looks comes from `family-montage`. Load it too, and follow its
*Videos*, *Photos*, *Dissolves*, *Sound*, *Look* and *Tool quirks* sections as
written. Where this file says something different, this file wins.

## Ground rules

- Never modify, move, or delete the source videos or photos.
- Month names and the year may go in titles without asking, but only from shots
  whose date came from the camera or the file name. Ask before using a person's
  name, a place, or an event ("Grandma's 70th").
- Do not import the whole year. Importing converts every video and is slow.
  Find the shots first, then import only the candidates.
- Music: a track the user supplies or one generated in the project. Do not fetch
  commercial songs.
- Choosing the song: if the user did not name one, look in the project and in the
  folders they have added (`browse_local_media`, `kind: "audio"`). Pick one only if
  you can say why it suits this video, and check it with `analyze_music` or
  `detect_beats`. If nothing clearly fits, say what is missing and ask. Never
  settle for the closest match, a built-in sample track, or an unrequested
  generated one.
- Save a named version (`manage_versions`) before every round of changes.

## 1. See the year

Call `browse_local_media` on the folder with `recursive: true` and the `year`. It
reads when each file was taken and returns an overview: files, days and occasions
per month, and a suggested number of shots for each. An occasion is a run of days
in a row, such as a trip or a birthday. Only occasions with a suggested shot are
listed; `occasionCount` says how many there were.

- **Which year.** If the user did not say, use the year with the most files in
  `filesPerYear`, and say so. In January, "this year" usually means last year.
- **An `artifactId` instead of an answer** means it was too long to show. Ask for
  less (`shots` or a smaller `limit`).
- **`truncated: true`** means part of the folder was not read. Browse its
  subfolders one at a time and add the results up yourself.
- **`unsureFiles`** have no date from a camera or a name, only the day the file
  was saved, which is often the day it was downloaded. Never place one by that
  date. Use it only if the picture settles the month (a birthday cake, snow, the
  same outfit as a dated shot) or the user tells you.
- **Empty months.** Say which. Ask once whether there is another folder; if not,
  skip the month without a title. Never fill it from another month.
- **Several phones.** A clock set wrong shows up as one phone's files sitting
  hours or days away from the same scene on another. Mention it; do not guess.

If the tool rejects `year`, the app is older than this skill. Say so, and work out
months from file names instead.

## 2. Agree the shape

Settle these in one message, with a suggestion for each. Show the month table
from step 1 in plain words, so that the user can say "more of the beach".

| | Suggest |
| --- | --- |
| Style | Warm and steady (default), or lively |
| Length | Two to three minutes, or the length of the song |
| Titles | Month names; seasons if the video is under 90 seconds or has fewer than 8 months |
| Opening and closing words | The year; "See you in 2027" or nothing |
| Must-haves | "Anything that has to be in it?" Ask this. Only the family knows |

Number of shots for the months. Leave out the time for the opening, closing run
and last shot (about 30 seconds together) before multiplying:

- Warm: 15 a minute, 3 to 5 seconds each.
- Lively: 25 a minute, 2 to 3 seconds each, plain cuts on the beat inside a month
  and a dissolve only between months. No other mashup effects unless asked.

Then call `browse_local_media` again with `shots` set to that number. For seasons,
add the months up: winter is December to February, so a calendar year opens and
closes with winter; title them "Winter", "Spring", "Summer", "Autumn" and
"December".

## 3. Choose, month by month

**With an approved shortlist.** If the project has a timeline named exactly
`Shortlist - approved`, choose from it first. It comes from the best moments
finder.

- `manage_timelines` with `list` finds it; read it with `read_project` (`view:
  timeline`, its `timelineId`) and `manage_markers` (`list`, same `timelineId`).
  The last section of `family-best-moments` has the details.
- One clip per pick. `srcInFrame` and `durationInFrames` are the part to use, in
  project frames. Its marker, matched by `itemId`, carries the note
  `rating | kind | what happens | sound | peak`. 5 is best. The last part is a time
  in the original video (`peak 12.4s`) or the main face in a photo
  (`face 0.42,0.37`), which is the `fx, fy` that the photo framing needs.
- A marker whose clip is gone is a pick the user turned down. Do not use it.
- `check sound` means nobody has listened yet. Ask before letting it through.
- It holds no dates. Match each pick's file name to the listing below. If two
  files share a name, compare the pictures.
- If only `Shortlist - to review` exists, the user has not said yes yet. Ask them
  to look at it, or offer to choose without it.
- If a month has fewer picks than its share, look for more in that month's files
  and tell the user which ones they have not seen.

**Without one.** For each month call `browse_local_media` with `year`, `month` and
`shots` set to about three times the month's share. It lists that many files,
spread over the occasions and days, oldest first. Make the same call with
`kind: video` too: photos usually outnumber videos and would crowd them out.
Import these candidates, look at every one (`view_asset_frames`), and keep the
best. If an occasion yields nothing good, list the whole month (no `shots`,
`limit: 60`, then `nextOffset`) and look there again. Use a burst only once.

**The share is a guide.** It stops the biggest trip taking over, so:

- Move at most a shot or two between months, and only for something that earns it:
  a birth, a first step, a wedding. Tell the user.
- Inside a month, keep to the split between occasions. A trip gets at most half of
  its month while there is anything else to show.
- If the total comes back lower than asked, the year has too few different days.
  Make the video shorter; do not add near-duplicates.

**Then check the whole list at once:**

- Every person the user mentioned appears in at least three different months.
  Name whoever appears least; it is often the one holding the phone.
- Not the same kind of shot twice in a row, and not always the same child first.
- Ordinary days are in there, not only parties. They are what people miss later.
- Each month opens on a shot that says when it is (snow, a beach, school bags) and
  has room for its title.

## 4. Lay it out

| Part | What | On screen |
| --- | --- | --- |
| Opening | Year title over the best wide or group shot, from any month | 6 to 8 s |
| Months | In order. First shot carries the month title | see step 2 |
| Closing run | One face from each month, in order, no titles | 1 to 2 s each |
| Last shot | Everyone together, or the most recent good shot, under the closing words | 6 to 8 s |

- **Order by `takenAt`** inside a month. It is the one video where the viewer
  notices a wrong order. The opening and last shots may break it.
- **Never use a moment twice.** The closing run needs a different moment from the
  one its month already showed. Leave out months that have no second good face.
- **Music.** Run `detect_beats` and put changes on strong beats as `family-montage`
  describes. Lay out from both ends: the closing run starts where the song's last
  chorus or fullest part begins, and the last shot takes its ending. The months
  share what is between. If the song swells earlier, put the best moment of
  *whichever month falls there* on it; do not move a moment out of its month.
- **Closing run.** Plain cuts, one per strong beat (every second one if that is
  under a second). Close, clear faces only: nobody has time to search the frame.
- **Between months:** a 36 frame cross dissolve. Keep `builtin:tr-dip-to-black` for
  the last cut before the closing run; twelve blackouts chop the year up.
- **Real sound:** two to five moments across the year, no two in the same month.
- **Look.** A year of cameras and seasons varies a lot. Correct shots that are too
  dark or off-colour, but leave winter cool and summer warm.

## 5. Titles

Use the title sizes, fades and font from `family-montage`, with these changes:

- **Month title:** `fontSize` 96, `fontWeight` 600, the full month name, on the
  month's first shot, 2.5 seconds, starting when the dissolve has finished. That shot must last at
  least 4 seconds in the warm style and 3.5 in the lively one.
- **Same place every time**, in the lower left: `props: {"align": "left"}` with
  `transform: {"x": 0, "y": 36}`, so short and long names start at the same edge. A title that moves from month to month has
  to be searched for. If it would cover a face, change the shot, not the title.
- **Shadow.** White letters vanish on snow and pale sky. Give every title
  `props: {"textShadow": "0 2px 6px rgba(0,0,0,0.85), 0 0 40px rgba(0,0,0,0.7)"}`.
- **Year title:** just the number, `fontSize` 200.
- Days ("4 July") only if the user asks.

## 6. Check before showing

- **Order and share.** Read the timeline back. List every shot with its month and
  `takenAt`, and count shots per month against the agreed table. Every shot must be
  in its own month, after the title for it.
- **Titles.** Render every title at its middle frame. Spelling, month, no face
  covered, readable on snow and bright sky.
- **Pictures.** The review step in `family-montage`, plus every closing-run shot.
- **Repeats.** No file appears twice with the same moment.

## What to tell the user

- Shots per month, in one short table, and any month that is thin or missing.
- Who appears least.
- Anything placed without a certain date, and why you put it there.
- What was checked on stills, and what only they can judge by watching with sound:
  whether the pace holds up over the whole year, whether the closing run lands with
  the music, and whether the voices are clear.

## Common corrections and what they mean

- "Too long": take one shot from every month before dropping any month.
- "Where is ...?": swap it for the weakest shot in **the same month**, so the
  balance and the timing after it stay put.
- "More of the trip": offer it as its own video with `family-montage`. If they still
  want it here, let it have its whole month before it takes from others.
- "That was not in March": trust them. Move it, then check other files from the same
  phone and day.

# ACE-Step (`provider: "acestep"`)

ACE-Step 1.5 is a free, MIT-licensed model running on the user's own computer. OpenChatCut talks to its REST API server (`/release_task` → poll `/query_result` → `/v1/audio`) at `ACESTEP_BASE_URL`, which must be a loopback address.

| Mode | Input | Key controls |
| --- | --- | --- |
| `t2m` | `prompt` ≤2000 | `lyrics` ≤5000, `isInstrumental`, `bpm` 30–300, `durationSeconds` 10–600, `audioFormat` mp3/wav/flac |

- Exactly one result per job. No lyrics means instrumental.
- The first job after the server starts can take several minutes while models download or load.
- Leave `audioFormat` unset (WAV) unless the user asks: MP3 needs ffmpeg on the ACE-Step server's PATH.
- Generated tracks can open and close with several near-silent seconds. Trim them on the timeline.
- "Not reachable" means the ACE-Step API server is not running. Ask the user to start it; never fall back to a paid provider silently.
- Tempo, length and structure are requests, not guarantees. Run `detect_beats` on the result before cutting to it.
- The output can resemble existing music; ACE-Step asks users to check originality before publishing.

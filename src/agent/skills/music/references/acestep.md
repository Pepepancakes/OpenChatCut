# ACE-Step (`provider: "acestep"`)

ACE-Step 1.5 is a free, MIT-licensed model running on the user's own computer. OpenChatCut talks to its REST API server (`/release_task` → poll `/query_result` → `/v1/audio`) at `ACESTEP_BASE_URL`, which must be a loopback address.

| Mode | Input | Key controls |
| --- | --- | --- |
| `t2m` | `prompt` ≤2000 | `lyrics` ≤5000, `isInstrumental`, `bpm` 30–300, `durationSeconds` 10–600, `audioFormat` mp3/wav/flac |

- Exactly one result per job. No lyrics means instrumental.
- The first job after the server starts can take several minutes while models download or load.
- Leave `audioFormat` unset (WAV) unless the user asks: MP3 needs ffmpeg on the ACE-Step server's PATH.
- Generated tracks can open and close with several near-silent seconds. Trim them on the timeline.
- If `acestep` is listed as available, it is already installed. Never suggest installing it.
- With a start file at `~/.openchatcut/acestep.json`, OpenChatCut starts ACE-Step for the job and stops it about two minutes after the last one. A server the user started is used as is and left running.
- "Not running" means there is no start file and the user has not started it. Ask them to start it, wait about a minute, then retry; never fall back to a paid provider silently.
- "Could not start" includes the end of ACE-Step's own log. Report that error; do not retry in a loop.
- It uses a lot of memory while loaded. Do not run it alongside an export.

The start file (use the paths of the actual install):

```json
{ "command": ["path/to/python", "-u", "acestep/api_server.py", "--host", "127.0.0.1", "--port", "8001"], "cwd": "path/to/ACE-Step-1.5", "env": {} }
```

- Tempo, length and structure are requests, not guarantees. Run `detect_beats` on the result before cutting to it.
- The output can resemble existing music; ACE-Step asks users to check originality before publishing.

# Build brief: on-device YouTube transcript fetcher

## Goal

Given a YouTube URL, fetch the video's existing captions and return them as plain text. No transcription, no API key, no backend. The captions already exist on YouTube (uploaded or auto-generated); we just retrieve and parse them.

Two deliverables, built in this order:

1. **`fetch-transcript.js`** — a pure, runtime-agnostic module with the fetch-and-parse logic.
2. **A Node CLI harness** that imports the module and runs from the terminal, so you can prove the endpoint works against real videos before any phone deployment.
3. **A Scriptable script** for iOS that imports the same logic, reads a URL from the share sheet or clipboard, and copies the transcript to the clipboard.

The Node harness and the Scriptable script must call the **same** core function. Validate once, ship the validated thing.

## Hard constraints

- Runs entirely client-side. No server, no hosted API, no third-party transcription service.
- No API keys that I have to obtain or pay for. (The InnerTube key below is a public constant baked into YouTube's own clients, not a secret I provision.)
- Plain-text output. Do not try to add punctuation, speaker labels, or "clean up" auto-generated captions. Raw is expected and fine. See Notes.

## The retrieval flow

### Step 1 — Extract the 11-character video ID

Handle all common URL shapes:

- `https://www.youtube.com/watch?v=VIDEOID&t=...`
- `https://youtu.be/VIDEOID?si=...`
- `https://www.youtube.com/shorts/VIDEOID`
- `https://www.youtube.com/live/VIDEOID`
- `https://m.youtube.com/...` and `https://music.youtube.com/watch?v=...`

A regex like `/(?:v=|\/shorts\/|\/live\/|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/` covers these. If no ID is found, return a clear error, don't guess.

### Step 2 — Get the caption track list from the InnerTube player endpoint

```
POST https://www.youtube.com/youtubei/v1/player?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8

Headers:
  Content-Type: application/json
  User-Agent: com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip

Body:
{
  "context": {
    "client": {
      "clientName": "ANDROID",
      "clientVersion": "20.10.38",
      "androidSdkVersion": 30,
      "hl": "en",
      "gl": "US"
    }
  },
  "videoId": "<VIDEOID>"
}
```

From the JSON response:

- Check `playabilityStatus.status`. If it isn't `"OK"`, surface `playabilityStatus.reason` (age-gated, private, removed) and stop.
- Read caption tracks at `captions.playerCaptionsTracklistRenderer.captionTracks`. Each entry has `baseUrl`, `languageCode`, `name`, and `kind` (where `kind === "asr"` means auto-generated).
- If `captions` is absent, the video has no captions at all. Return a clear "no captions available" message.

### Step 3 — Choose a track

Preference order:

1. `languageCode` starts with `en` and `kind !== "asr"` (human-made English).
2. `languageCode` starts with `en` and `kind === "asr"` (auto English).
3. First available track. Optionally append `&tlang=en` to its `baseUrl` to get a translated version.

### Step 4 — Fetch and parse the caption data

Append `&fmt=json3` to the chosen `baseUrl` and GET it. JSON is far easier to parse than the default XML.

Response shape:

```json
{ "events": [ { "tStartMs": 0, "segs": [ { "utf8": "text" }, ... ] }, ... ] }
```

Concatenate every `segs[].utf8` across every event. Some events have no `segs` or contain only `\n`; skip those. Collapse runs of whitespace, trim, and return one plain-text string.

If the GET returns empty or a 403, treat it as a possible PO-token requirement (see Notes) and return an error that says so, rather than returning blank text.

## Node CLI harness

`node cli.js "<url-or-id>"` prints the total character count and the first ~500 characters.
`node cli.js --all urls.txt` loops over a newline-separated file of URLs and, for each, prints: the video ID, whether a track was found, the track kind (asr or manual), and the character count. On failure, print the failure reason, not a stack trace.

**I will supply my own podcast URLs for testing** — I have a backlog. Don't invent video IDs.

## Acceptance criteria

The Node harness must, before we move to the phone:

- Succeed on at least 5 different podcast videos I provide.
- Correctly report the no-captions case as a clean message, not a crash or empty string.
- Work across both a manually-captioned video and an auto-captioned one (the two can behave differently).

Only once this passes, build the Scriptable script.

## Scriptable script

- Reads input in this priority: share-sheet URL (`args.urls`, then `args.plainTexts`), then `args.shortcutParameter`, then the clipboard (`Pasteboard.paste()`).
- Uses Scriptable's `Request` for the HTTP calls and the same core function from the logic module (inline it into the script if Scriptable's import is awkward; keep it byte-identical to the validated version).
- On success: `Pasteboard.copy(transcript)` and show a brief confirmation (an `Alert` or `QuickLook`) with the character count, so I know it worked before I switch to Claude.
- On failure: show the specific reason.
- Include a one-line comment reminding me to enable "Show in Share Sheet" (URLs) in the script's settings.

## Knobs that may be stale — check these first when it breaks

This uses an undocumented YouTube endpoint, so it's brittle by nature. If the Node harness fails out of the gate, these are the things to vary, roughly in order:

- **Client version** (`clientVersion` / the version in the User-Agent). YouTube bumps these; an old value can get rejected.
- **Client name.** `ANDROID` has historically been the most permissive. If it fails, try the `IOS` client (with a matching iOS User-Agent and `clientVersion`), or the `WEB` client.
- **PO token.** YouTube has been rolling out a `po_token` requirement on `timedtext` URLs. If track listing works but the caption fetch returns empty/403, that's the likely cause. If so, fall back to scraping the watch-page HTML for `ytInitialPlayerResponse` and pulling `captionTracks` from there, and flag to me that the endpoint has tightened.
- **The InnerTube key** is the public web key embedded in YouTube's clients. It's not secret and rarely changes, but note it as a suspect if all else fails.

Don't paper over a failure by returning empty text. A loud, specific error is more useful than silence.

## Notes

- Auto-generated captions have no punctuation and no speaker labels. For interview/podcast summarizing this is a known downgrade from a dedicated transcription service. Expected. Do not attempt to fix it in this tool.
- Long episodes (2–3 hours) produce very large transcripts. Copying to the clipboard is the right move; just report the size.
- This is for personal use. It relies on an endpoint YouTube doesn't document and its terms don't permit, which is exactly why this lives as a personal Scriptable tool and not in a shipped App Store app.

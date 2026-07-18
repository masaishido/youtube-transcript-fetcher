# YouTube transcript fetcher

Client-side. No backend, no API key to provision, no third-party transcription. Pulls existing captions from YouTube's InnerTube endpoint and returns plain text.

## Requirements

- Node 18+ (uses native `fetch` and `node:test`). Tested on Node 24.
- No npm dependencies.

## CLI

```bash
# single URL or ID — prints metadata and the first ~500 chars
node cli.js "https://www.youtube.com/watch?v=VIDEOID"

# batch — newline-separated file, one row per URL with status / kind / lang / char-count
node cli.js --all urls.txt
```

On failure, the CLI prints a one-line reason (e.g. `FAIL: No captions available for this video.`) and exits non-zero for single mode. `--all` mode never exits non-zero — every line gets a row.

## Unit tests

```bash
node --test fetch-transcript.test.js
```

Pure helpers (`extractVideoId`, `parseJson3`, `pickCaptionTrack`) and `fetchTranscript` (with stubbed `fetchImpl`) are covered. No network calls in the suite.

## Scriptable (iOS)

`scriptable.js` inlines the validated `fetch-transcript.js` module body byte-for-byte and wraps Scriptable's `Request` as a `fetch` shim. To install:

1. Open Scriptable on iPhone → "+" → name it "YT Transcript".
2. Paste the contents of `scriptable.js`.
3. In the script's settings, enable **Show in Share Sheet** with **URLs** as the accepted type.
4. Test: open a YouTube video in Safari, tap Share → "YT Transcript". An alert shows the char count; the transcript is on the clipboard.

Input priority: share-sheet URL → share-sheet plain text → shortcut parameter → clipboard.

If you change `fetch-transcript.js` (e.g. bumping `clientVersion`), update the inlined region in `scriptable.js` to match. The two are designed to stay byte-identical between the `// === BEGIN inlined` and `// === END inlined` markers.

## Knobs that may be stale — check these first when it breaks

This uses an undocumented YouTube endpoint. If the CLI fails out of the gate, vary these in order:

1. **`clientVersion`** in `ANDROID_CLIENT` and the version baked into `ANDROID_UA` (top of `fetch-transcript.js`). YouTube bumps these; an old value can get rejected.
2. **`clientName`**. `ANDROID` is historically the most permissive. If it fails, try `IOS` (with a matching iOS User-Agent and `clientVersion`), or `WEB`.
3. **PO token.** YouTube has been rolling out a `po_token` requirement on `timedtext` URLs. If track listing works but the caption fetch returns empty or 403, that's the likely cause. Fallback: scrape the watch-page HTML for `ytInitialPlayerResponse` and pull `captionTracks` from there.
4. **`INNERTUBE_KEY`**. The public web key embedded in YouTube's clients. Rarely changes, but a suspect if all else fails.

Errors are loud and specific on purpose. Empty text would be worse than a clear failure.

## Notes

- Auto-generated captions have no punctuation or speaker labels. For interview/podcast summarization this is a known downgrade from a dedicated transcription service. Raw is expected.
- Long episodes (2–3 hours) produce very large transcripts. Clipboard is the right destination; the script reports the size.
- Personal use. Relies on an endpoint YouTube doesn't document and its terms don't permit — which is why this lives as a personal Scriptable tool and not a shipped app.

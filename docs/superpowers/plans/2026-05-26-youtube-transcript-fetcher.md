# YouTube Transcript Fetcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a client-side YouTube transcript fetcher with shared core logic, validated via a Node CLI and shipped as a Scriptable iOS script.

**Architecture:** A single CommonJS module (`fetch-transcript.js`) exports pure helpers (`extractVideoId`, `parseJson3`, `pickCaptionTrack`) plus an async `fetchTranscript(input, { fetchImpl })` whose HTTP transport is injectable. Node CLI uses global `fetch`; the Scriptable script pastes the same module body in and provides a `fetch` shim wrapping Scriptable's `Request`. Pure helpers are unit-tested with `node:test` against fixtures; network behavior is validated by running the CLI against real podcast URLs supplied by the user.

**Tech Stack:** Node 18+ (native `fetch`, native `node:test`), zero npm dependencies. Scriptable (iOS) for the phone deliverable.

---

## File Structure

- `fetch-transcript.js` — core module, CommonJS. Exports: `extractVideoId`, `parseJson3`, `pickCaptionTrack`, `fetchTranscript`, and internal constants `INNERTUBE_KEY`, `ANDROID_CLIENT`.
- `cli.js` — Node CLI harness. Two modes: single URL or `--all <file>`.
- `fetch-transcript.test.js` — unit tests using `node:test` against fixtures.
- `fixtures/player-response.sample.json` — trimmed sample of an InnerTube player response with `captionTracks`.
- `fixtures/json3-captions.sample.json` — trimmed sample of a `fmt=json3` caption track.
- `fixtures/player-response-no-captions.json` — sample where `captions` is absent.
- `fixtures/player-response-unplayable.json` — sample with `playabilityStatus.status !== "OK"`.
- `scriptable.js` — iOS Scriptable script. Inlines a copy of the module body (kept byte-identical to the validated `fetch-transcript.js`) and wraps Scriptable's `Request` as a `fetch` shim.
- `README.md` — short usage notes (CLI commands, Scriptable install steps, the "knobs that may be stale" checklist).

No `package.json`. Node 18+ has everything needed; absence of a manifest keeps this a personal-tool repo, not a publishable package.

---

## Task 1: `extractVideoId` + tests

**Files:**
- Create: `fetch-transcript.js`
- Create: `fetch-transcript.test.js`

- [ ] **Step 1: Write the failing test**

```js
// fetch-transcript.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractVideoId } = require('./fetch-transcript');

test('extractVideoId: standard watch URL', () => {
  assert.equal(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s'), 'dQw4w9WgXcQ');
});

test('extractVideoId: youtu.be short link with si tracking param', () => {
  assert.equal(extractVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc123'), 'dQw4w9WgXcQ');
});

test('extractVideoId: shorts URL', () => {
  assert.equal(extractVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: live URL', () => {
  assert.equal(extractVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: embed URL', () => {
  assert.equal(extractVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: music.youtube.com watch URL', () => {
  assert.equal(extractVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: m.youtube.com watch URL', () => {
  assert.equal(extractVideoId('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: bare 11-char ID passed through', () => {
  assert.equal(extractVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('extractVideoId: returns null on garbage', () => {
  assert.equal(extractVideoId('https://example.com/foo'), null);
  assert.equal(extractVideoId(''), null);
  assert.equal(extractVideoId(null), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test fetch-transcript.test.js`
Expected: FAIL — `Cannot find module './fetch-transcript'`.

- [ ] **Step 3: Write minimal implementation**

```js
// fetch-transcript.js
'use strict';

const VIDEO_ID_RE = /(?:v=|\/shorts\/|\/live\/|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/;
const BARE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractVideoId(input) {
  if (typeof input !== 'string' || input.length === 0) return null;
  if (BARE_ID_RE.test(input)) return input;
  const m = input.match(VIDEO_ID_RE);
  return m ? m[1] : null;
}

module.exports = { extractVideoId };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test fetch-transcript.test.js`
Expected: PASS — all 9 tests green.

- [ ] **Step 5: Commit**

(Skip — this is a personal scratch project with no git initialized per the environment line `Is a git repository: false`. Confirm with the user whether to `git init`; if no, omit commit steps from this point forward.)

---

## Task 2: `parseJson3` + tests + fixture

**Files:**
- Create: `fixtures/json3-captions.sample.json`
- Modify: `fetch-transcript.js` (add `parseJson3`)
- Modify: `fetch-transcript.test.js` (add tests)

- [ ] **Step 1: Create the fixture**

```json
// fixtures/json3-captions.sample.json
{
  "wireMagic": "pb3",
  "events": [
    { "tStartMs": 0, "dDurationMs": 1500, "segs": [{ "utf8": "Hello " }, { "utf8": "world" }] },
    { "tStartMs": 1500, "dDurationMs": 500, "segs": [{ "utf8": "\n" }] },
    { "tStartMs": 2000, "dDurationMs": 1000 },
    { "tStartMs": 3000, "dDurationMs": 2000, "segs": [{ "utf8": "this   is   spaced" }] },
    { "tStartMs": 5000, "dDurationMs": 1000, "segs": [{ "utf8": "  trailing  " }] }
  ]
}
```

- [ ] **Step 2: Write the failing tests**

Append to `fetch-transcript.test.js`:

```js
const { parseJson3 } = require('./fetch-transcript');
const fs = require('node:fs');
const path = require('node:path');

const sampleJson3 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/json3-captions.sample.json'), 'utf8')
);

test('parseJson3: concatenates segs, skips empty/newline events, collapses whitespace', () => {
  const text = parseJson3(sampleJson3);
  assert.equal(text, 'Hello world this is spaced trailing');
});

test('parseJson3: empty events array returns empty string', () => {
  assert.equal(parseJson3({ events: [] }), '');
});

test('parseJson3: missing events key returns empty string', () => {
  assert.equal(parseJson3({}), '');
});

test('parseJson3: handles segs with undefined utf8 fields', () => {
  const doc = { events: [{ segs: [{}, { utf8: 'ok' }, { utf8: undefined }] }] };
  assert.equal(parseJson3(doc), 'ok');
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test fetch-transcript.test.js`
Expected: FAIL — `parseJson3 is not a function`.

- [ ] **Step 4: Implement `parseJson3`**

Add to `fetch-transcript.js`:

```js
function parseJson3(doc) {
  if (!doc || !Array.isArray(doc.events)) return '';
  const parts = [];
  for (const ev of doc.events) {
    if (!ev || !Array.isArray(ev.segs)) continue;
    for (const seg of ev.segs) {
      if (seg && typeof seg.utf8 === 'string') parts.push(seg.utf8);
    }
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

module.exports = { extractVideoId, parseJson3 };
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test fetch-transcript.test.js`
Expected: PASS — 13 tests green.

---

## Task 3: `pickCaptionTrack` + tests

**Files:**
- Modify: `fetch-transcript.js` (add `pickCaptionTrack`)
- Modify: `fetch-transcript.test.js` (add tests)

- [ ] **Step 1: Write the failing tests**

Append:

```js
const { pickCaptionTrack } = require('./fetch-transcript');

const en = { languageCode: 'en', kind: undefined, baseUrl: 'u-en' };
const enAsr = { languageCode: 'en', kind: 'asr', baseUrl: 'u-en-asr' };
const enUS = { languageCode: 'en-US', kind: undefined, baseUrl: 'u-en-us' };
const ja = { languageCode: 'ja', kind: undefined, baseUrl: 'u-ja' };

test('pickCaptionTrack: prefers human English over auto English', () => {
  const t = pickCaptionTrack([enAsr, en]);
  assert.equal(t.track, en);
  assert.equal(t.reason, 'en-manual');
});

test('pickCaptionTrack: prefers auto English over non-English', () => {
  const t = pickCaptionTrack([ja, enAsr]);
  assert.equal(t.track, enAsr);
  assert.equal(t.reason, 'en-asr');
});

test('pickCaptionTrack: accepts en-US as English', () => {
  const t = pickCaptionTrack([enUS]);
  assert.equal(t.track, enUS);
  assert.equal(t.reason, 'en-manual');
});

test('pickCaptionTrack: falls back to first non-English with tlang hint', () => {
  const t = pickCaptionTrack([ja]);
  assert.equal(t.track, ja);
  assert.equal(t.reason, 'fallback-translated');
});

test('pickCaptionTrack: empty list returns null', () => {
  assert.equal(pickCaptionTrack([]), null);
  assert.equal(pickCaptionTrack(null), null);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test fetch-transcript.test.js`
Expected: FAIL — `pickCaptionTrack is not a function`.

- [ ] **Step 3: Implement `pickCaptionTrack`**

Add to `fetch-transcript.js`:

```js
function pickCaptionTrack(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const isEn = (t) => typeof t.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('en');
  const manualEn = tracks.find((t) => isEn(t) && t.kind !== 'asr');
  if (manualEn) return { track: manualEn, reason: 'en-manual' };
  const asrEn = tracks.find((t) => isEn(t) && t.kind === 'asr');
  if (asrEn) return { track: asrEn, reason: 'en-asr' };
  return { track: tracks[0], reason: 'fallback-translated' };
}

module.exports = { extractVideoId, parseJson3, pickCaptionTrack };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test fetch-transcript.test.js`
Expected: PASS — 18 tests green.

---

## Task 4: `fetchTranscript` (network function) + fixture-based test

**Files:**
- Create: `fixtures/player-response.sample.json`
- Create: `fixtures/player-response-no-captions.json`
- Create: `fixtures/player-response-unplayable.json`
- Modify: `fetch-transcript.js` (add `fetchTranscript` + `INNERTUBE_KEY` + `ANDROID_CLIENT`)
- Modify: `fetch-transcript.test.js` (add tests with injected fake fetch)

- [ ] **Step 1: Create the fixtures**

```json
// fixtures/player-response.sample.json
{
  "playabilityStatus": { "status": "OK" },
  "captions": {
    "playerCaptionsTracklistRenderer": {
      "captionTracks": [
        { "baseUrl": "https://www.youtube.com/api/timedtext?lang=en&v=ABC", "languageCode": "en", "name": { "simpleText": "English" } },
        { "baseUrl": "https://www.youtube.com/api/timedtext?lang=en&v=ABC&kind=asr", "languageCode": "en", "kind": "asr", "name": { "simpleText": "English (auto-generated)" } }
      ]
    }
  }
}
```

```json
// fixtures/player-response-no-captions.json
{ "playabilityStatus": { "status": "OK" } }
```

```json
// fixtures/player-response-unplayable.json
{ "playabilityStatus": { "status": "LOGIN_REQUIRED", "reason": "Sign in to confirm your age" } }
```

- [ ] **Step 2: Write the failing tests**

Append to `fetch-transcript.test.js`:

```js
const { fetchTranscript } = require('./fetch-transcript');

function makeFetchStub(responses) {
  // responses: array of { match: (url, init) => bool, status, body, text }
  return async (url, init) => {
    const match = responses.find((r) => r.match(url, init));
    if (!match) throw new Error(`unstubbed fetch: ${url}`);
    return {
      ok: match.status >= 200 && match.status < 300,
      status: match.status,
      async json() { return typeof match.body === 'string' ? JSON.parse(match.body) : match.body; },
      async text() { return match.text ?? (typeof match.body === 'string' ? match.body : JSON.stringify(match.body)); }
    };
  };
}

test('fetchTranscript: happy path returns text + metadata', async () => {
  const player = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response.sample.json'), 'utf8'));
  const json3 = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/json3-captions.sample.json'), 'utf8'));
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: player },
    { match: (u) => u.includes('timedtext') && u.includes('fmt=json3'), status: 200, body: json3 }
  ]);
  const r = await fetchTranscript('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { fetchImpl });
  assert.equal(r.videoId, 'dQw4w9WgXcQ');
  assert.equal(r.languageCode, 'en');
  assert.equal(r.kind, 'manual');
  assert.equal(r.text, 'Hello world this is spaced trailing');
  assert.equal(r.characterCount, r.text.length);
});

test('fetchTranscript: throws clean error on invalid URL', async () => {
  await assert.rejects(
    fetchTranscript('https://example.com/foo', { fetchImpl: async () => { throw new Error('should not be called'); } }),
    /could not extract video id/i
  );
});

test('fetchTranscript: surfaces playabilityStatus when not OK', async () => {
  const unplayable = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response-unplayable.json'), 'utf8'));
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: unplayable }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /LOGIN_REQUIRED.*Sign in to confirm your age/
  );
});

test('fetchTranscript: clean message when no caption tracks exist', async () => {
  const noCaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response-no-captions.json'), 'utf8'));
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: noCaps }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /no captions available/i
  );
});

test('fetchTranscript: 403 on timedtext flags possible PO-token requirement', async () => {
  const player = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response.sample.json'), 'utf8'));
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: player },
    { match: (u) => u.includes('timedtext'), status: 403, body: '' }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /po.?token|403/i
  );
});

test('fetchTranscript: empty timedtext body flags possible PO-token requirement', async () => {
  const player = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response.sample.json'), 'utf8'));
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: player },
    { match: (u) => u.includes('timedtext'), status: 200, body: { events: [] } }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /empty|po.?token/i
  );
});

test('fetchTranscript: appends tlang=en when falling back to non-English track', async () => {
  const player = {
    playabilityStatus: { status: 'OK' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [
      { baseUrl: 'https://www.youtube.com/api/timedtext?lang=ja&v=ABC', languageCode: 'ja', name: { simpleText: 'Japanese' } }
    ]}}
  };
  const json3 = { events: [{ segs: [{ utf8: 'translated' }] }] };
  let timedTextUrl = '';
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: player },
    { match: (u) => { if (u.includes('timedtext')) { timedTextUrl = u; return true; } return false; }, status: 200, body: json3 }
  ]);
  const r = await fetchTranscript('dQw4w9WgXcQ', { fetchImpl });
  assert.match(timedTextUrl, /tlang=en/);
  assert.match(timedTextUrl, /fmt=json3/);
  assert.equal(r.text, 'translated');
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test fetch-transcript.test.js`
Expected: FAIL — `fetchTranscript is not a function`.

- [ ] **Step 4: Implement `fetchTranscript`**

Add to `fetch-transcript.js`:

```js
const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const ANDROID_CLIENT = {
  clientName: 'ANDROID',
  clientVersion: '20.10.38',
  androidSdkVersion: 30,
  hl: 'en',
  gl: 'US'
};
const ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';

async function fetchTranscript(input, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetchTranscript: no fetch implementation available (Node 18+ or pass { fetchImpl })');
  }
  const videoId = extractVideoId(input);
  if (!videoId) throw new Error(`Could not extract video id from input: ${String(input).slice(0, 80)}`);

  const playerResp = await fetchImpl(
    `https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': ANDROID_UA },
      body: JSON.stringify({ context: { client: ANDROID_CLIENT }, videoId })
    }
  );
  if (!playerResp.ok) throw new Error(`InnerTube player request failed: HTTP ${playerResp.status}`);
  const player = await playerResp.json();

  const status = player?.playabilityStatus?.status;
  if (status && status !== 'OK') {
    const reason = player?.playabilityStatus?.reason ?? '(no reason given)';
    throw new Error(`Video not playable: ${status} — ${reason}`);
  }

  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks) || tracks.length === 0) {
    throw new Error('No captions available for this video.');
  }

  const picked = pickCaptionTrack(tracks);
  if (!picked) throw new Error('No captions available for this video.');

  let url = picked.track.baseUrl;
  if (!url.includes('fmt=')) url += '&fmt=json3';
  if (picked.reason === 'fallback-translated' && !/[?&]tlang=/.test(url)) url += '&tlang=en';

  const ttResp = await fetchImpl(url, { headers: { 'User-Agent': ANDROID_UA } });
  if (ttResp.status === 403) {
    throw new Error('Caption fetch returned 403 — likely a PO-token requirement on timedtext. See README "knobs that may be stale".');
  }
  if (!ttResp.ok) throw new Error(`Caption fetch failed: HTTP ${ttResp.status}`);

  let json;
  try { json = await ttResp.json(); }
  catch { throw new Error('Caption response was not JSON (json3 format expected).'); }

  const text = parseJson3(json);
  if (!text) {
    throw new Error('Caption response was empty — possible PO-token requirement, or this track has no usable segments.');
  }

  return {
    videoId,
    languageCode: picked.track.languageCode,
    kind: picked.track.kind === 'asr' ? 'asr' : 'manual',
    pickReason: picked.reason,
    text,
    characterCount: text.length
  };
}

module.exports = { extractVideoId, parseJson3, pickCaptionTrack, fetchTranscript, INNERTUBE_KEY, ANDROID_CLIENT, ANDROID_UA };
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test fetch-transcript.test.js`
Expected: PASS — 25 tests green.

---

## Task 5: Node CLI harness (`cli.js`)

**Files:**
- Create: `cli.js`

- [ ] **Step 1: Implement the CLI**

```js
#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { fetchTranscript, extractVideoId } = require('./fetch-transcript');

function printUsage() {
  console.error('Usage:');
  console.error('  node cli.js "<url-or-id>"           # print char count + first ~500 chars');
  console.error('  node cli.js --all <urls.txt>        # report per-URL summary from newline-separated file');
}

async function runSingle(input) {
  try {
    const r = await fetchTranscript(input);
    const preview = r.text.length > 500 ? r.text.slice(0, 500) + '…' : r.text;
    console.log(`videoId: ${r.videoId}`);
    console.log(`language: ${r.languageCode}  kind: ${r.kind}  pick: ${r.pickReason}`);
    console.log(`chars: ${r.characterCount}`);
    console.log('---');
    console.log(preview);
  } catch (err) {
    console.error(`FAIL: ${err.message}`);
    process.exitCode = 1;
  }
}

async function runAll(file) {
  let lines;
  try { lines = fs.readFileSync(file, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean); }
  catch (err) { console.error(`Cannot read ${file}: ${err.message}`); process.exitCode = 1; return; }

  for (const line of lines) {
    const id = extractVideoId(line) ?? '(no-id)';
    try {
      const r = await fetchTranscript(line);
      console.log(`${id}\tok\t${r.kind}\t${r.languageCode}\t${r.characterCount}`);
    } catch (err) {
      console.log(`${id}\tfail\t-\t-\t${err.message}`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) { printUsage(); process.exitCode = 1; return; }
  if (args[0] === '--all') {
    if (!args[1]) { printUsage(); process.exitCode = 1; return; }
    await runAll(args[1]);
  } else {
    await runSingle(args[0]);
  }
}

main();
```

- [ ] **Step 2: Smoke test the CLI with a bad URL**

Run: `node cli.js "not-a-url"`
Expected output (stderr): `FAIL: Could not extract video id from input: not-a-url`. Exit code 1.

- [ ] **Step 3: Smoke test the CLI with `--all` on a tiny test file**

Run:
```bash
printf 'not-a-url\nhttps://example.com/no-id\n' > /tmp/yt-test-urls.txt
node cli.js --all /tmp/yt-test-urls.txt
```
Expected: two lines, both starting `(no-id)\tfail\t…`.

---

## Task 6: Acceptance — validate against user-supplied URLs (CHECKPOINT)

This is a human-in-the-loop checkpoint. Do not proceed to the Scriptable script until acceptance is met.

- [ ] **Step 1: Ask the user for 5+ podcast URLs**

Prompt:
> "The module + CLI are built and unit tests pass. Per the brief's acceptance criteria, please paste 5+ podcast URLs (and ideally one you know has no captions, and one mix of manually-captioned + auto-captioned). I'll run them through `node cli.js --all` and report results."

- [ ] **Step 2: Write URLs to `test-urls.txt` and run `--all` mode**

Run: `node cli.js --all test-urls.txt`

- [ ] **Step 3: Verify acceptance criteria**

Confirm:
- At least 5 URLs succeed.
- A no-captions video reports a clean "No captions available" message, not a crash or empty string.
- Both a manually-captioned video and an auto-captioned video work (different `kind` values reported).

- [ ] **Step 4: If anything fails, work through the "knobs that may be stale" checklist from the brief**

In order: `clientVersion` bump, swap `ANDROID` → `IOS` or `WEB` client, suspect PO-token requirement, then InnerTube key. Update `ANDROID_CLIENT` / `ANDROID_UA` constants in `fetch-transcript.js` as needed and re-run unit tests + CLI.

- [ ] **Step 5: Get explicit go-ahead from the user before continuing to Task 7**

---

## Task 7: Scriptable iOS script (`scriptable.js`)

**Files:**
- Create: `scriptable.js`

- [ ] **Step 1: Write the Scriptable script**

The script (a) inlines the validated module body byte-identically, (b) shims `fetch` over Scriptable's `Request`, (c) reads input by priority, (d) copies the transcript on success / alerts on failure.

```js
// scriptable.js
// Reminder: enable "Show in Share Sheet" → "URLs" in this script's settings.

// === BEGIN INLINED fetch-transcript.js (keep byte-identical to validated version) ===
// Paste the full contents of fetch-transcript.js here, EXCEPT:
//   - Remove the final `module.exports = { ... }` line
//   - Keep the functions and constants in scope for the script body below
// (Inlining is intentional — Scriptable's require for project-local files is awkward.)
// === END INLINED ===

// Scriptable adapter: fetch-shaped wrapper around Scriptable's Request.
async function scriptableFetch(url, init = {}) {
  const req = new Request(url);
  req.method = init.method || 'GET';
  if (init.headers) req.headers = init.headers;
  if (init.body) req.body = init.body;
  // Use loadString so we control JSON parsing and can see empty/error bodies.
  const body = await req.loadString();
  const status = req.response?.statusCode ?? 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return JSON.parse(body); },
    async text() { return body; }
  };
}

function readInput() {
  if (args.urls && args.urls.length > 0) return args.urls[0];
  if (args.plainTexts && args.plainTexts.length > 0) return args.plainTexts[0];
  if (args.shortcutParameter) return String(args.shortcutParameter);
  return Pasteboard.paste();
}

async function main() {
  const input = readInput();
  if (!input) {
    const a = new Alert(); a.title = 'No input'; a.message = 'Share a YouTube URL or copy one to the clipboard.'; a.addAction('OK'); await a.present(); return;
  }
  try {
    const r = await fetchTranscript(input, { fetchImpl: scriptableFetch });
    Pasteboard.copy(r.text);
    const a = new Alert();
    a.title = 'Transcript copied';
    a.message = `${r.characterCount.toLocaleString()} chars · ${r.kind} · ${r.languageCode}\nVideo: ${r.videoId}`;
    a.addAction('OK');
    await a.present();
  } catch (err) {
    const a = new Alert();
    a.title = 'Failed';
    a.message = String(err.message || err);
    a.addAction('OK');
    await a.present();
  }
}

await main();
Script.complete();
```

- [ ] **Step 2: Produce a build artifact with the actual inlined body**

The above template has a paste-here marker. Build the real `scriptable.js` by concatenating the file contents (this can be a Bash one-liner the user runs, or done by the assistant): take everything in `fetch-transcript.js` except the final `module.exports = …` line, drop the `'use strict';` line (Scriptable runs strict by default), and substitute it into the marker block.

- [ ] **Step 3: User installs on iPhone**

Tell the user:
1. Open Scriptable on iPhone → "+" → name it "YT Transcript".
2. Paste the contents of `scriptable.js` (the built version, not the template).
3. In script settings, enable "Show in Share Sheet" with "URLs" as the accepted type.
4. Test: open a YouTube video in Safari, tap Share → "YT Transcript". Expect an alert showing the char count, transcript on clipboard.

---

## Task 8: `README.md` (short)

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write a minimal README**

Content: one-paragraph overview, CLI usage (single + `--all`), Scriptable install steps (3 lines), and a verbatim copy of the brief's "knobs that may be stale" checklist (so it lives next to the code when something breaks in six months).

---

## Self-Review

**Spec coverage:**
- URL shape handling → Task 1.
- InnerTube player call with Android client → Task 4 (`fetchTranscript`).
- Playability status handling → Task 4 (test + impl).
- Track preference (en-manual > en-asr > first + tlang=en) → Task 3 + Task 4.
- `fmt=json3` parse and whitespace collapse → Task 2.
- Empty / 403 timedtext → PO-token error → Task 4 (two tests).
- Node CLI single-URL mode (char count + first 500) → Task 5.
- Node CLI `--all` mode → Task 5.
- Acceptance against ≥5 user URLs, no-captions case, manual + asr → Task 6.
- Scriptable input priority (share sheet → shortcut → clipboard) → Task 7.
- Scriptable success/failure UI + clipboard copy → Task 7.
- "Show in Share Sheet" reminder comment → Task 7.
- Same core function in Node + Scriptable → Task 7 (inline + injectable `fetchImpl`).
- "Knobs that may be stale" surfaced for future debugging → README (Task 8) + Task 6 step 4.

**Placeholders:** none — every step has runnable code or a runnable command.

**Type/signature consistency:** `fetchTranscript` returns `{ videoId, languageCode, kind, pickReason, text, characterCount }` in Tasks 4, 5, and 7. `pickCaptionTrack` returns `{ track, reason }` consistently across Tasks 3 and 4. `parseJson3` signature `(doc) → string` consistent across Tasks 2 and 4.

**One open clarifier deferred to execution:** `git init` or no. Default: no, since the environment line reports `Is a git repository: false`. Confirm at Task 1 Step 5.

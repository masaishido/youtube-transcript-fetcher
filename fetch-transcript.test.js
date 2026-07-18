'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  extractVideoId,
  parseJson3,
  pickCaptionTrack,
  fetchTranscript
} = require('./fetch-transcript');

// ---------- extractVideoId ----------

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

// ---------- parseJson3 ----------

const sampleJson3 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/json3-captions.sample.json'), 'utf8')
);

test('parseJson3: concatenates segs, skips empty/newline events, collapses whitespace', () => {
  assert.equal(parseJson3(sampleJson3), 'Hello world this is spaced trailing');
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

// ---------- pickCaptionTrack ----------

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

// ---------- fetchTranscript (network function, injected fake fetch) ----------

function makeFetchStub(responses) {
  return async (url, init) => {
    const match = responses.find((r) => r.match(url, init));
    if (!match) throw new Error(`unstubbed fetch: ${url}`);
    const bodyStr = typeof match.body === 'string' ? match.body : JSON.stringify(match.body);
    return {
      ok: match.status >= 200 && match.status < 300,
      status: match.status,
      async json() { return JSON.parse(bodyStr); },
      async text() { return bodyStr; }
    };
  };
}

const samplePlayer = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response.sample.json'), 'utf8'));
const sampleNoCaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response-no-captions.json'), 'utf8'));
const sampleUnplayable = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/player-response-unplayable.json'), 'utf8'));

test('fetchTranscript: happy path returns text + metadata', async () => {
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: samplePlayer },
    { match: (u) => u.includes('timedtext') && u.includes('fmt=json3'), status: 200, body: sampleJson3 }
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
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: sampleUnplayable }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /LOGIN_REQUIRED.*Sign in to confirm your age/
  );
});

test('fetchTranscript: clean message when no caption tracks exist', async () => {
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: sampleNoCaps }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /no captions available/i
  );
});

test('fetchTranscript: 403 on timedtext flags possible PO-token requirement', async () => {
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: samplePlayer },
    { match: (u) => u.includes('timedtext'), status: 403, body: '' }
  ]);
  await assert.rejects(
    fetchTranscript('dQw4w9WgXcQ', { fetchImpl }),
    /po.?token|403/i
  );
});

test('fetchTranscript: empty timedtext body flags possible PO-token requirement', async () => {
  const fetchImpl = makeFetchStub([
    { match: (u) => u.includes('youtubei/v1/player'), status: 200, body: samplePlayer },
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

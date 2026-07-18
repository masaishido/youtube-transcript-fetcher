'use strict';

// Runtime-agnostic core. In Node 18+, globalThis.fetch is used by default.
// In Scriptable, pass a fetch-shaped wrapper around Request via opts.fetchImpl.

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const ANDROID_CLIENT = {
  clientName: 'ANDROID',
  clientVersion: '20.10.38',
  androidSdkVersion: 30,
  hl: 'en',
  gl: 'US'
};
const ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';

const VIDEO_ID_RE = /(?:v=|\/shorts\/|\/live\/|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/;
const BARE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractVideoId(input) {
  if (typeof input !== 'string' || input.length === 0) return null;
  if (BARE_ID_RE.test(input)) return input;
  const m = input.match(VIDEO_ID_RE);
  return m ? m[1] : null;
}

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

// Plain string-op URL param helpers. We don't use WHATWG URL because Scriptable's
// JavaScriptCore engine doesn't expose `URL` / `URLSearchParams` as globals.
function hasQueryParam(url, key) {
  return new RegExp('[?&]' + key + '=').test(url);
}
function setQueryParam(url, key, value) {
  const re = new RegExp('([?&])' + key + '=[^&#]*');
  const encoded = encodeURIComponent(value);
  if (re.test(url)) return url.replace(re, '$1' + key + '=' + encoded);
  return url + (url.indexOf('?') >= 0 ? '&' : '?') + key + '=' + encoded;
}

function pickCaptionTrack(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const isEn = (t) => typeof t.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('en');
  const manualEn = tracks.find((t) => isEn(t) && t.kind !== 'asr');
  if (manualEn) return { track: manualEn, reason: 'en-manual' };
  const asrEn = tracks.find((t) => isEn(t) && t.kind === 'asr');
  if (asrEn) return { track: asrEn, reason: 'en-asr' };
  return { track: tracks[0], reason: 'fallback-translated' };
}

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

  const status = player && player.playabilityStatus && player.playabilityStatus.status;
  if (status && status !== 'OK') {
    const reason = (player.playabilityStatus && player.playabilityStatus.reason) || '(no reason given)';
    throw new Error(`Video not playable: ${status} — ${reason}`);
  }

  const tracks = player
    && player.captions
    && player.captions.playerCaptionsTracklistRenderer
    && player.captions.playerCaptionsTracklistRenderer.captionTracks;
  if (!Array.isArray(tracks) || tracks.length === 0) {
    throw new Error('No captions available for this video.');
  }

  const picked = pickCaptionTrack(tracks);
  if (!picked) throw new Error('No captions available for this video.');

  // baseUrl is signed but `fmt` and `tlang` are not in `sparams`, so we can override them.
  // Many tracks come back with fmt=srv3 (XML) pre-set; force json3 so parseJson3 can read it.
  let url = setQueryParam(picked.track.baseUrl, 'fmt', 'json3');
  if (picked.reason === 'fallback-translated' && !hasQueryParam(url, 'tlang')) {
    url = setQueryParam(url, 'tlang', 'en');
  }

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

module.exports = {
  extractVideoId,
  parseJson3,
  pickCaptionTrack,
  fetchTranscript,
  INNERTUBE_KEY,
  ANDROID_CLIENT,
  ANDROID_UA
};

'use strict';
const { INNERTUBE_KEY, ANDROID_CLIENT, ANDROID_UA, extractVideoId, pickCaptionTrack } = require('./fetch-transcript');

(async () => {
  const input = process.argv[2];
  const videoId = extractVideoId(input);
  console.log('videoId:', videoId);

  const playerResp = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': ANDROID_UA },
    body: JSON.stringify({ context: { client: ANDROID_CLIENT }, videoId })
  });
  console.log('player status:', playerResp.status);
  const player = await playerResp.json();
  console.log('playability:', player?.playabilityStatus?.status, '-', player?.playabilityStatus?.reason);

  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  console.log('tracks count:', Array.isArray(tracks) ? tracks.length : 'none');
  if (Array.isArray(tracks)) {
    for (const t of tracks) console.log('  -', t.languageCode, t.kind || 'manual', t.baseUrl?.slice(0, 140));
  }

  const picked = pickCaptionTrack(tracks);
  console.log('picked:', picked?.reason);
  let url = picked.track.baseUrl;
  if (!/[?&]fmt=/.test(url)) url += '&fmt=json3';
  if (picked.reason === 'fallback-translated' && !/[?&]tlang=/.test(url)) url += '&tlang=en';
  console.log('timedtext URL:', url);

  const ttResp = await fetch(url, { headers: { 'User-Agent': ANDROID_UA } });
  console.log('tt status:', ttResp.status);
  console.log('tt content-type:', ttResp.headers.get('content-type'));
  const body = await ttResp.text();
  console.log('tt body length:', body.length);
  console.log('tt body first 400 chars:');
  console.log(body.slice(0, 400));
})();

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
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  } catch (err) {
    console.error(`Cannot read ${file}: ${err.message}`);
    process.exitCode = 1;
    return;
  }

  console.log('videoId\tstatus\tkind\tlang\tdetail');
  for (const line of lines) {
    const id = extractVideoId(line) || '(no-id)';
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

import assert from 'node:assert/strict';
import { createConstantContactRequester } from '../server/constant-contact-requests.js';

function fixture(responses) {
  let time = 0;
  const starts = [];
  const request = createConstantContactRequester({
    now: () => time,
    sleep: async ms => { time += ms; },
    fetchImpl: async () => {
      starts.push(time);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next || new Response('{}');
    },
  });
  return { request, starts };
}
const throttled = headers => new Response('{"error_key":"throttled"}', { status: 429, headers });
let f = fixture([throttled({ 'Retry-After': '2' })]);
await Promise.all([f.request('/one'), f.request('/two'), f.request('/three')]);
assert.deepEqual(f.starts, [0, 2000, 2350, 2700], 'Retries honor Retry-After and concurrent callers share pacing');
f = fixture([throttled(), throttled(), throttled(), throttled()]);
await assert.rejects(f.request('/'), /still limiting requests/);
assert.deepEqual(f.starts, [0, 1000, 3000, 7000], 'Retries use bounded exponential backoff');
await f.request('/next');
assert.equal(f.starts.length, 5, 'Failed request does not break queue');
f = fixture([new Response('{"error_key":"quota_exceeded"}', { status: 429 })]);
await assert.rejects(f.request('/'), /daily request limit/);
assert.equal(f.starts.length, 1, 'Daily quota is not retried');
f = fixture([throttled({ 'Retry-After': '120' })]);
await assert.rejects(f.request('/'), /still limiting requests/);
assert.equal(f.starts.length, 1, 'Long cooldown does not hold current request open');
f = fixture([throttled({ 'Retry-After': new Date(5000).toUTCString() })]);
await f.request('/');
assert.deepEqual(f.starts, [0, 5000], 'HTTP-date Retry-After is supported');
f = fixture([new Error('network failure')]);
await assert.rejects(f.request('/'), /network failure/);
await f.request('/next');
assert.equal(f.starts.length, 2);
console.log('PASS: Constant Contact pacing, concurrent requests, throttle recovery, retry limits, Retry-After, daily quotas, and queue recovery.');

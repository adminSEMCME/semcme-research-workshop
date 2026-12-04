// Share pacing across all API requests in this server process.
export function createConstantContactRequester({
  fetchImpl = (...args) => fetch(...args),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now,
} = {}) {
  let queue = Promise.resolve();
  let nextRequestAt = 0;
  return (url, options) => {
    const operation = queue.then(async () => {
      for (let attempt = 0; ; attempt += 1) {
        await sleep(Math.max(0, nextRequestAt - now()));
        nextRequestAt = now() + 350;
        const response = await fetchImpl(url, options);
        if (response.status !== 429) return response;
        const body = await response.clone().json().catch(() => ({}));
        if (body.error_key === 'quota_exceeded') {
          throw new Error('Constant Contact has reached its daily request limit. Please try syncing again after midnight UTC.');
        }
        const retryAfter = response.headers.get('retry-after');
        const seconds = retryAfter === null ? NaN : Number(retryAfter);
        const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - now();
        const wait = Math.max(1000 * 2 ** attempt, Number.isFinite(delay) ? delay : 0);
        nextRequestAt = Math.max(nextRequestAt, now() + wait);
        if (attempt >= 3 || wait > 30000) {
          throw new Error('Constant Contact is still limiting requests. Please wait a few minutes and try syncing again.');
        }
        await response.body?.cancel();
      }
    });
    queue = operation.catch(() => {});
    return operation;
  };
}

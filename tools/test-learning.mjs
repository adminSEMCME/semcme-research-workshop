import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';

Object.assign(process.env, {
  NODE_ENV: 'test', RWS_DATABASE_URL: 'postgres://test:test@127.0.0.1:1/test',
  GLOBAL_ADMIN_USERNAME: 'test-admin', GLOBAL_ADMIN_PASSWORD: 'test-password',
  RWS_SESSION_SECRET: 'local-learning-tests-only', COOKIE_SECURE: 'false',
  CONSTANT_CONTACT_REGISTRATION_RECHECK_MINUTES: '0', CONSTANT_CONTACT_RWS_EVENT_ID: 'test-event',
});
const db = await PGlite.create();
const { pool } = await import('../server/db.js');
const execute = async (sql, params) => {
  if (sql.includes('pg_advisory_')) return { rows: [] };
  if (!params && sql.includes('CREATE TABLE')) return db.exec(sql);
  const result = await db.query(sql, params);
  for (const row of result.rows) for (const key of ['file_data', 'certificate_pdf']) if (row[key]) row[key] = Buffer.from(row[key]);
  return result;
};
pool.query = execute;
// PGlite has one connection. Serialize transactions to model independent PG clients.
let connectionQueue = Promise.resolve();
pool.connect = async () => {
  const previous = connectionQueue;
  let release;
  connectionQueue = new Promise(resolve => { release = resolve; });
  await previous;
  return { query: execute, release };
};
const realFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  assert.equal(new URL(input).hostname, '127.0.0.1', 'Tests must never contact live services');
  return realFetch(input, options);
};
let server, browser;
try {
  const { default: app } = await import('../server/server.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { config } = await import('../server/config.js');
  config.appBaseUrl = base;
  const request = (path, method = 'GET', body, cookie = '') => realFetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  await request('/api/health');
  const { upsertUserFromRegistration, createSession, replaceLibraryContent } = await import('../server/repositories.js');
  const { getOriginalLibrary, clearLibraryCache } = await import('../server/library.js');
  const original = getOriginalLibrary();
  assert.equal(original.sections.length, 13);
  assert.ok(original.sections.every(s => s.presenter && s.items.filter(i => i.type === 'evaluation').length === 1 && s.items.filter(i => i.type === 'recording').length === 1));
  // Exercise live records where the admin saved only name and credentials.
  const fullCarlos = original.sections[1].presenter;
  original.sections[1].items.find(i => i.type === 'recording').speaker = 'Carlos Rios-Bedoya, MPH, ScD';
  await replaceLibraryContent(original);
  clearLibraryCache();
  const user = await upsertUserFromRegistration({ email: 'learner@example.org', fullName: 'María de la Cruz', degree: 'MD, PhD', eventId: 'test-event' });
  const other = await upsertUserFromRegistration({ email: 'other@example.org', fullName: 'Other Learner', eventId: 'test-event' });
  const cookie = `rws_session=${(await createSession(user.id)).token}`;
  const otherCookie = `rws_session=${(await createSession(other.id)).token}`;
  const login = await request('/api/admin/login', 'POST', { username: 'test-admin', password: 'test-password' });
  const adminCookie = login.headers.get('set-cookie').split(';')[0];
  const library = await (await request('/api/library', 'GET', undefined, cookie)).json();
  const first = library.sections[0], second = library.sections[1];
  const root = section => `/api/learning/lectures/${encodeURIComponent(section.lectureKey)}`;
  const video = section => section.items.find(item => item.type === 'recording');
  const answers = { q1: 5, q2: 4, q3: 3, q4: 5, q5: 4, q6: 5, q7: 5, q8: '<script>alert(1)</script>', q9: '=SUM(1,2)' };
  assert.equal((await request('/api/learning/progress')).status, 401);
  assert.equal((await request(root(first) + '/evaluation/open', 'POST', {}, cookie)).status, 403);
  assert.equal((await request(root(first) + '/evaluation', 'POST', { answers }, cookie)).status, 403);
  const slides = first.items.find(i => i.type === 'slides');
  assert.equal((await request(root(first) + `/materials/${slides.id}/open`, 'POST', {}, cookie)).status, 200);
  assert.equal((await request(root(first) + '/evaluation/open', 'POST', {}, cookie)).status, 403, 'Slides do not unlock evaluation');
  assert.equal((await request(root(first) + '/materials/not-real/open', 'POST', {}, cookie)).status, 404);
  for (let i = 0; i < 2; i++) assert.equal((await request(root(first) + `/materials/${video(first).id}/open`, 'POST', {}, cookie)).status, 200);
  const opened = await (await request(root(first) + '/evaluation/open', 'POST', {}, cookie)).json();
  assert.equal(opened.questions.length, 9);
  assert.match(opened.questions[3], /Isabella Graham, MD/);
  assert.equal(opened.proposedName, 'María de la Cruz, MD, PhD');
  const payload = { answers, revision: opened.lecture.revision, certificateName: 'María de la Cruz, MD, PhD' };
  assert.equal((await request(root(first) + '/evaluation', 'POST', { ...payload, revision: 'stale' }, cookie)).status, 409);
  assert.equal((await request(root(first) + '/evaluation', 'POST', { ...payload, answers: { ...answers, q1: 6 } }, cookie)).status, 400);
  assert.equal((await request(root(first) + '/evaluation', 'POST', { ...payload, certificateName: 'X'.repeat(101) }, cookie)).status, 400);
  assert.equal((await request(root(first) + '/evaluation', 'POST', { ...payload, certificateName: 'Name 😀' }, cookie)).status, 400);
  assert.equal((await db.query('SELECT COUNT(*) FROM rws_evaluation_responses')).rows[0].count, 0, 'Failed generation saves no answers or completion');
  const submitted = await Promise.all([request(root(first) + '/evaluation', 'POST', payload, cookie), request(root(first) + '/evaluation', 'POST', payload, cookie)]);
  assert.ok(submitted.every(res => res.status === 200));
  const results = await Promise.all(submitted.map(res => res.json()));
  assert.equal(results[0].completion.id, results[1].completion.id, 'Concurrent retry reuses certificate');
  assert.equal((await db.query('SELECT COUNT(*) FROM rws_evaluation_responses')).rows[0].count, 1);
  const completion = results[0].completion;
  assert.equal((await request(completion.downloadUrl, 'GET', undefined, otherCookie)).status, 404, 'Other users cannot download certificate');
  assert.equal((await request(completion.downloadUrl)).status, 401);
  const download = await request(completion.downloadUrl, 'GET', undefined, cookie);
  assert.equal(download.headers.get('content-type'), 'application/pdf');
  const bytes = Buffer.from(await download.arrayBuffer());
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  assert.deepEqual(Buffer.from(await (await request(completion.downloadUrl, 'GET', undefined, cookie)).arrayBuffer()), bytes, 'Redownload is byte-for-byte identical');
  const after = await (await request(root(first) + '/evaluation/open', 'POST', {}, cookie)).json();
  assert.equal(after.completion.completedAt, completion.completedAt);
  assert.equal((await request(root(first) + '/evaluation/open', 'POST', {}, otherCookie)).status, 403, 'Unlock is per user');
  assert.equal((await request(root(second) + '/evaluation/open', 'POST', {}, cookie)).status, 403, 'Unlock is per lecture');
  await request(root(second) + `/materials/${video(second).id}/open`, 'POST', {}, cookie);
  const secondEval = await (await request(root(second) + '/evaluation/open', 'POST', {}, cookie)).json();
  assert.equal(secondEval.certificateName, payload.certificateName, 'Name confirmed once');
  assert.match(secondEval.questions[3], /Carlos Rios-Bedoya, MPH, ScD/);
  const secondSubmit = await request(root(second) + '/evaluation', 'POST', { answers, revision: secondEval.lecture.revision, certificateName: 'Changed Name' }, cookie);
  assert.equal(secondSubmit.status, 200);
  assert.equal((await secondSubmit.json()).completion.certificateName, payload.certificateName, 'Saved name cannot be replaced by later submissions');
  const history = await (await request(`/api/admin/learning/users/${user.id}`, 'GET', undefined, adminCookie)).json();
  assert.equal(history.completions.length, 2);
  assert.equal(history.events.filter(e => e.event_type === 'video_opened' && e.lecture_key === first.lectureKey).length, 2);
  assert.equal(history.events.filter(e => e.event_type === 'certificate_downloaded').length, 2);
  for (const event of history.events) assert.ok(Number.isFinite(Date.parse(event.occurred_at)));
  assert.equal((await request('/api/admin/learning/responses', 'GET', undefined, cookie)).status, 401);
  const report = await (await request('/api/admin/learning/responses', 'GET', undefined, adminCookie)).json();
  assert.equal(report.total, 2);
  assert.equal((await request('/api/admin/learning/response-summary', 'GET', undefined, cookie)).status, 401);
  const summary = await (await request('/api/admin/learning/response-summary', 'GET', undefined, adminCookie)).json();
  assert.equal(summary.summaries.length, 13);
  const firstSummary = summary.summaries.find(s => s.key === first.lectureKey);
  assert.equal(firstSummary.total, 1);
  assert.deepEqual(firstSummary.ratings[0], [0, 0, 0, 0, 1]);
  assert.deepEqual(firstSummary.ratings[1], [0, 0, 0, 1, 0]);
  assert.deepEqual(firstSummary.comments, [[answers.q8], [answers.q9]]);
  assert.equal(firstSummary.questions.length, 9);
  assert.equal(JSON.stringify(summary).includes(user.email), false);

  assert.equal(JSON.stringify(report).includes(user.email), false);
  const columns = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='rws_evaluation_responses'")).rows.map(r => r.column_name);
  assert.ok(!columns.some(name => /user|email|completed_at|created_at|certificate|session/.test(name)), 'Anonymous answers have no account identifiers or precise timestamps');
  assert.equal((await (await request(`/api/admin/learning/responses?lecture=${encodeURIComponent(first.lectureKey)}`, 'GET', undefined, adminCookie)).json()).total, 1);
  const exported = await (await request('/api/admin/learning/responses.csv', 'GET', undefined, adminCookie)).text();
  assert.ok(exported.includes("'=SUM(1,2)"), 'CSV formula injection is neutralized');
  assert.equal((await request('/api/admin/learning/completions.csv', 'GET', undefined, adminCookie)).status, 200);
  await request(`/api/admin/learning/users/${user.id}/certificates/${completion.id}`, 'GET', undefined, adminCookie);
  assert.equal((await db.query("SELECT COUNT(*) FROM rws_learning_activity WHERE event_type='certificate_downloaded'")).rows[0].count, 2, 'Admin download is not recorded as user download');
  await db.exec(await readFile(new URL('../backend/schema.sql', import.meta.url), 'utf8'));
  assert.equal((await db.query('SELECT COUNT(*) FROM rws_lecture_completions')).rows[0].count, 2, 'Repeat migration preserves issued certificates');
  // Resource edits and deletion do not cascade into learner records or PDF snapshots.
  await db.query('UPDATE rws_library_sections SET slug=$2,name=$3 WHERE slug=$1', [first.id, 'renamed-slug', 'Renamed lecture']);
  clearLibraryCache();
  const renamed = await (await request('/api/library', 'GET', undefined, cookie)).json();
  assert.ok(renamed.sections.some(s => s.lectureKey === first.lectureKey), 'Lecture identity survives slug edit');
  await db.query('UPDATE rws_library_sections SET slug=$2,name=$3 WHERE slug=$1', ['renamed-slug', first.id, first.name]);
  clearLibraryCache();
  await mkdir('tmp/certificates', { recursive: true });
  await writeFile('tmp/certificates/issued-test.pdf', bytes);
  const { createCertificate } = await import('../server/certificates.js');
  const { proposedCertificateName } = await import('../server/certificates.js');
  assert.equal(proposedCertificateName({ full_name: 'Shane Ross', degree: 'MD, PhD', role_title: 'Director of Medical Research' }), 'Shane Ross, MD, PhD');
  assert.equal(proposedCertificateName({ full_name: 'Shane Ross', degree: 'Professor', role_title: 'Director' }), 'Shane Ross');
  await writeFile('tmp/certificates/long-name.pdf', await createCertificate({ name: 'María-José Alexandra de la Cruz Hernández, MD, PhD, MPH', title: second.name, completedAt: '2026-01-02T02:00:00Z' }));
  console.log('PASS: video gating, per-user/per-lecture progress, exact speaker questions, validation, rollback, concurrent duplicate prevention, saved name, PDF ownership and immutable downloads, anonymous reports, CSV safety, activity timestamps, and additive migrations.');

  if (process.argv.includes('--browser')) {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addCookies([{ name: 'rws_session', value: otherCookie.split('=')[1], url: base }]);
    // Browser QA uses fixture data only; block external video requests.
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Test video opened</p>' }));
    await context.route('https://www.youtube.com/iframe_api', route => route.fulfill({ contentType: 'application/javascript', body: `
      window.testPlayers = [];
      window.YT = { PlayerState: { PLAYING: 1 }, Player: class {
        constructor(frame, options) { window.testPlayers.push({ frame, emit: data => options.events.onStateChange({ data }) }); }
      }};
      window.onYouTubeIframeAPIReady();
    ` }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.locator('[data-evaluation]').first().waitFor();
    assert.equal(await page.locator('.about-contact').isVisible(), true, 'Contacts visible with details collapsed');
    assert.equal(await page.locator('.about-contact').evaluate(node => node.closest('details') === null), true);
    assert.equal(await page.locator('.presenter-details').nth(1).locator('p').textContent(), fullCarlos, 'Full original presenter description restored for shortened database record');
    assert.equal(await page.locator('#availableCount').textContent(), '13');
    assert.equal(await page.locator('#viewedCount').textContent(), '0');
    assert.equal(await page.locator('#evaluationsCount').textContent(), '0');
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `No overflow at ${width}`);
      if (width > 700) {
        const boxes = await page.locator('.recording-media').evaluateAll(nodes => nodes.slice(0, innerWidth > 1200 ? 3 : 2).map(n => n.getBoundingClientRect().top));
        assert.ok(Math.max(...boxes) - Math.min(...boxes) < 2, `Video alignment at ${width}`);
      }
      await page.screenshot({ path: `tmp/certificates/dashboard-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const presenter = page.locator('.presenter-details').first();
    await presenter.locator('summary').click();
    assert.equal(await presenter.getAttribute('open'), '');
    await presenter.locator('summary').click();
    assert.equal(await presenter.getAttribute('open'), null);
    await page.locator('.section-list').screenshot({ path: 'tmp/certificates/cards.png' });
    assert.equal(await page.locator('[data-evaluation]').first().isDisabled(), true);
    await page.waitForFunction(() => window.testPlayers?.length === 13);
    assert.equal(await page.locator('[data-youtube-material]').count(), 13);
    await page.evaluate(() => window.testPlayers[0].emit(5));
    await page.evaluate(() => window.testPlayers[0].emit(3));
    assert.equal(await page.locator('[data-evaluation]').first().isDisabled(), true, 'Cued and buffering do not unlock');
    await page.evaluate(() => window.testPlayers[0].emit(1));
    await page.waitForFunction(() => !document.querySelector('[data-evaluation]').disabled).catch(async error => { console.log('Browser errors:', errors); console.log('Status:', await page.locator('.learning-message').allTextContents()); await page.screenshot({path:'tmp/certificates/browser-failure.png'}); throw error; });
    assert.equal(await page.locator('[data-evaluation]').nth(1).isDisabled(), true);
    assert.equal(await page.locator('#viewedCount').textContent(), '1');
    await page.screenshot({ path: 'tmp/certificates/portal.png', fullPage: false });
    await page.locator('[data-evaluation]').first().click();
    await page.locator('#evaluationForm:not([hidden])').waitFor();
    assert.equal(await page.locator('fieldset').count(), 7);
    assert.equal(await page.locator('textarea').count(), 2);
    await page.screenshot({ path: 'tmp/certificates/evaluation.png', fullPage: true });
    for (let i = 1; i <= 7; i++) await page.locator(`input[name=q${i}][value="5"]`).check();
    await page.locator('#certificateName').fill('Other Learner, MD');
    await page.locator('#confirmName').check();
    await page.locator('#submitButton').click();
    await page.locator('#completion:not([hidden])').waitFor();
    await page.screenshot({ path: 'tmp/certificates/completion.png', fullPage: true });
    await page.goto(base);
    await page.locator('#certificateHistory:not([hidden])').waitFor();
    assert.equal(await page.locator('#evaluationsCount').textContent(), '1');
    assert.equal(await page.locator('[data-evaluation]').first().isDisabled(), true);
    await page.waitForFunction(() => window.testPlayers?.length === 13);
    await page.evaluate(() => window.testPlayers[1].emit(1));
    await page.waitForFunction(() => !document.querySelectorAll('[data-evaluation]')[1].disabled);
    await page.locator('[data-evaluation]').nth(1).click();
    await page.locator('#evaluationForm:not([hidden])').waitFor();
    assert.equal(await page.locator('#certificateNameSection').isVisible(), false, 'Name confirmation not shown again');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'tmp/certificates/evaluation-mobile.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await context.addCookies([{ name: adminCookie.split('=')[0], value: adminCookie.split('=')[1], url: base }]);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(base + '/admin');
    await page.locator('.user-history-toggle').first().waitFor();
    await page.locator(`tr[data-user-id="${user.id}"] .user-history-toggle`).click();
    await page.locator('.lecture-history').first().waitFor();
    await page.locator('.lecture-history summary').first().click();
    await page.locator('.users-panel').screenshot({ path: 'tmp/certificates/admin-history.png' });
    await page.locator('#loadResponses').click();
    await page.locator('.lecture-evaluation-report').first().waitFor();
    assert.equal(await page.locator('.question-total').count(), 13 * 7);
    assert.equal(await page.locator('.raw-submissions').count(), 13);
    await page.locator('#responseSearch').fill('Overview of Statistics');
    assert.equal(await page.locator('.lecture-evaluation-report').count(), 1);
    await page.locator('#responseSearch').fill('');
    assert.equal(await page.locator('.lecture-evaluation-report').count(), 13);

    await page.locator('.evaluation-report-panel').screenshot({ path: 'tmp/certificates/admin-responses.png' });
    assert.equal(await page.locator('#responseList script').count(), 0);
    assert.deepEqual(errors, [], 'No browser JavaScript errors');
    console.log('PASS: browser flow, locked evaluations, video unlock, submission, certificate download button, persistent progress/name, mobile layout, admin accordions and reports.');
  }
  // Removing a lecture cannot destroy issued PDFs or expose another hidden lecture.
  await db.query('DELETE FROM rws_library_sections WHERE slug=$1', [first.id]);
  clearLibraryCache();
  assert.deepEqual(Buffer.from(await (await request(completion.downloadUrl, 'GET', undefined, cookie)).arrayBuffer()), bytes);
  assert.equal((await request(root(first) + '/evaluation/open', 'POST', {}, cookie)).status, 404);
  await db.query('UPDATE rws_library_sections SET is_visible=FALSE WHERE slug=$1', [second.id]);
  clearLibraryCache();
  assert.equal((await request(root(second) + `/materials/${video(second).id}/open`, 'POST', {}, cookie)).status, 404);
  await db.query('UPDATE rws_library_sections SET is_visible=FALSE');
  clearLibraryCache();
  assert.equal((await (await request('/api/library', 'GET', undefined, cookie)).json()).sections.length, 0, 'An entirely hidden catalog does not fall back to original lectures');
  await db.exec('CREATE ROLE rws_test_public; GRANT USAGE ON SCHEMA public TO rws_test_public; GRANT SELECT ON rws_evaluation_responses,rws_lecture_completions,rws_learning_activity TO rws_test_public; SET ROLE rws_test_public;');
  for (const table of ['rws_evaluation_responses', 'rws_lecture_completions', 'rws_learning_activity']) {
    assert.equal((await db.query(`SELECT COUNT(*) FROM ${table}`)).rows[0].count, 0, 'RLS prevents public-role access');
  }
  await db.exec('RESET ROLE');
  console.log('PASS: deleted/hidden lecture protection, preserved certificate snapshots, and public-role RLS isolation.');
} finally {
  if (browser) await browser.close();
  globalThis.fetch = realFetch;
  if (server) await new Promise(resolve => server.close(resolve));
  await pool.end();
  await db.close();
}

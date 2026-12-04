const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
const timestamp = value => value ? new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'medium' }) : 'Not yet';
const eventLabels = { video_opened: 'Video opened', material_opened: 'Material opened', evaluation_opened: 'Evaluation opened', evaluation_completed: 'Evaluation completed', certificate_issued: 'Certificate issued', certificate_downloaded: 'Certificate download requested' };
async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Unable to load records.');
  return data;
}
function elapsed(from, to) {
  if (!from || !to) return 'Not yet';
  const seconds = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
  const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600), minutes = Math.floor(seconds % 3600 / 60);
  return [days ? `${days}d` : '', hours ? `${hours}h` : '', `${minutes}m`, `${seconds % 60}s`].filter(Boolean).join(' ');
}
function historyMarkup(data, userId) {
  const lectures = new Map();
  for (const event of data.events) {
    if (!lectures.has(event.lecture_key)) lectures.set(event.lecture_key, { title: event.lecture_title, events: [] });
    lectures.get(event.lecture_key).events.push(event);
  }
  for (const completion of data.completions) {
    if (!lectures.has(completion.lectureKey)) lectures.set(completion.lectureKey, { title: completion.lectureTitle, events: [] });
    lectures.get(completion.lectureKey).completion = completion;
  }
  const perDay = new Map();
  for (const c of data.completions) {
    const date = new Date(c.completedAt).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
    perDay.set(date, (perDay.get(date) || 0) + 1);
  }
  return `<div class="user-history-content"><p><strong>Certificate name:</strong> ${esc(data.certificateName || 'Not confirmed yet')}</p>
    <p>Times shown in America/New_York. Opened means clicked, not verified viewing. Download events record requests, not proof the file was saved.</p>
    ${perDay.size ? `<p><strong>Certificates by completion day:</strong> ${[...perDay].map(([date, count]) => `${esc(date)}: ${count}`).join(' · ')}</p>` : ''}
    ${lectures.size ? [...lectures.values()].map(lecture => {
      const firstVideo = lecture.events.find(e => e.event_type === 'video_opened')?.occurred_at;
      const firstEval = lecture.events.find(e => e.event_type === 'evaluation_opened')?.occurred_at;
      const done = lecture.completion;
      return `<details class="lecture-history"><summary>${esc(lecture.title)} <span>${done ? 'Completed' : 'In progress'}</span></summary>
        <dl class="activity-timing"><div><dt>Video first opened</dt><dd>${esc(timestamp(firstVideo))}</dd></div>
          <div><dt>Evaluation first opened</dt><dd>${esc(timestamp(firstEval))}</dd></div>
          <div><dt>Evaluation completed</dt><dd>${esc(timestamp(done?.completedAt))}</dd></div>
          <div><dt>Video to evaluation open</dt><dd>${esc(elapsed(firstVideo, firstEval))}</dd></div>
          <div><dt>Evaluation open to submission</dt><dd>${esc(elapsed(firstEval, done?.completedAt))}</dd></div>
          <div><dt>Video open to submission</dt><dd>${esc(elapsed(firstVideo, done?.completedAt))}</dd></div></dl>
        ${done ? `<p>Issued to ${esc(done.certificateName)} on ${esc(timestamp(done.issuedAt))}. <a href="/api/admin/learning/users/${encodeURIComponent(userId)}/certificates/${encodeURIComponent(done.id)}">Download certificate</a></p>` : ''}
        <ol class="activity-events">${lecture.events.map(event => `<li><time>${esc(timestamp(event.occurred_at))}</time><span>${esc(eventLabels[event.event_type] || event.event_type)}${event.material_title ? ': ' + esc(event.material_title) : ''}</span></li>`).join('')}</ol>
      </details>`;
    }).join('') : '<p>No tracked activity yet. Activity is recorded from the launch of this feature.</p>'}</div>`;
}
$('#usersTableBody').addEventListener('click', async event => {
  const row = event.target.closest('tr[data-user-id]');
  if (!row || event.target.closest('a')) return;
  const button = row.querySelector('.user-history-toggle');
  const userId = row.dataset.userId;
  const existing = document.getElementById(`user-history-${userId}`);
  if (existing) { existing.remove(); button.setAttribute('aria-expanded', 'false'); return; }
  button.setAttribute('aria-expanded', 'true');
  const detail = document.createElement('tr');
  detail.id = `user-history-${userId}`;
  detail.className = 'user-history-row';
  detail.innerHTML = '<td colspan="5"><p role="status">Loading activity...</p></td>';
  row.after(detail);
  try {
    const data = await request(`/api/admin/learning/users/${encodeURIComponent(userId)}`);
    if (detail.isConnected) detail.firstElementChild.innerHTML = historyMarkup(data, userId);
  } catch (error) { if (detail.isConnected) detail.firstElementChild.textContent = error.message; }
});

let page = 1, generation = 0;
const query = () => new URLSearchParams({ lecture: $('#responseLecture').value, month: $('#responseMonth').value, page });
function exportLink() { $('#exportResponses').href = `/api/admin/learning/responses.csv?${query()}`; }
async function loadResponses() {
  const thisGeneration = ++generation;
  $('#responseStatus').className = 'message';
  $('#responseStatus').textContent = 'Loading anonymous responses...';
  exportLink();
  try {
    const data = await request(`/api/admin/learning/responses?${query()}`);
    if (generation !== thisGeneration) return;
    const selected = $('#responseLecture').value;
    $('#responseLecture').innerHTML = '<option value="">All lectures</option>' + data.lectures.map(l => `<option value="${esc(l.lecture_key)}">${esc(l.lecture_title)}</option>`).join('');
    $('#responseLecture').value = selected;
    const labels = ['Overall experience', 'Scope and content', 'Understanding', 'Speaker', 'Level of information', 'Information quality', 'Recommend to a colleague', 'Comments and suggestions', 'Future topics'];
    $('#responseList').innerHTML = data.responses.map(row => `<details class="anonymous-response"><summary>${esc(row.lecture_title)} <span>${esc(row.month)} · Anonymous response</span></summary>
      <p>Speaker: ${esc(row.speaker)}</p><dl>${labels.map((label, i) => `<div><dt>${i + 1}. ${label}</dt><dd>${i < 7 ? esc(row.answers[`q${i + 1}`]) + ' / 5' : esc(row.answers[`q${i + 1}`] || 'No comment')}</dd></div>`).join('')}</dl></details>`).join('');
    $('#responseStatus').textContent = `${data.total} anonymous response${data.total === 1 ? '' : 's'}.`;
    $('#responsePagination').hidden = data.total <= 50;
    $('#responsePage').textContent = `Page ${page} of ${Math.max(1, Math.ceil(data.total / 50))}`;
    $('#previousResponses').disabled = page <= 1;
    $('#nextResponses').disabled = page * 50 >= data.total;
  } catch (error) {
    if (generation !== thisGeneration) return;
    $('#responseStatus').className = 'message error';
    $('#responseStatus').textContent = error.message;
    $('#responseList').innerHTML = '';
    $('#responsePagination').hidden = true;
  }
}
$('#loadResponses').addEventListener('click', () => { page = 1; loadResponses(); });
for (const id of ['responseLecture', 'responseMonth']) $(`#${id}`).addEventListener('change', () => { page = 1; loadResponses(); });
$('#previousResponses').addEventListener('click', () => { page = Math.max(1, page - 1); loadResponses(); });
$('#nextResponses').addEventListener('click', () => { page++; loadResponses(); });

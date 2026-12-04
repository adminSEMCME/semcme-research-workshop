const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
const timestamp = value => value ? new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'medium' }) : 'Not yet';
async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Unable to load records.');
  return data;
}
function historyMarkup(data) {
  return `<div class="user-history-content"><p><strong>Total certificates:</strong> ${data.completions.length}</p>
    ${data.completions.length ? data.completions.map(completion => {
      const firstVideo = data.events
        .filter(event => event.lecture_key === completion.lectureKey && event.event_type === 'video_opened')
        .map(event => event.occurred_at)
        .sort((a, b) => new Date(a) - new Date(b))[0];
      return `<details class="lecture-history"><summary>${esc(completion.lectureTitle)}</summary>
        <dl class="activity-timing">
          <div><dt>Video started</dt><dd>${esc(timestamp(firstVideo))}</dd></div>
          <div><dt>Evaluation completed</dt><dd>${esc(timestamp(completion.completedAt))}</dd></div>
        </dl>
      </details>`;
    }).join('') : '<p>No certificates yet.</p>'}</div>`;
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
    if (detail.isConnected) detail.firstElementChild.innerHTML = historyMarkup(data);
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

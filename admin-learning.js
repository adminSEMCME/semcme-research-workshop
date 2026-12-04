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
let responseReports = [];
const query = () => new URLSearchParams({ lecture: $('#responseLecture').value, month: $('#responseMonth').value, page });
function exportLink() { $('#exportResponses').href = `/api/admin/learning/responses.csv?${query()}`; }
function ratingLabel(question, rating) {
  const endpoints = [0, 5].includes(question) ? ['Poor', 'Excellent'] : question === 6 ? ['Definitely Not', 'Definitely Yes'] : ['Strongly Disagree', 'Strongly Agree'];
  return `${rating}${rating === 1 ? ' - ' + endpoints[0] : rating === 5 ? ' - ' + endpoints[1] : ''}`;
}
function reportMarkup(report) {
  const exportQuery = new URLSearchParams({ lecture: report.key, month: $('#responseMonth').value });
  return `<section class="lecture-evaluation-report">
    <header><h3>${esc(report.title)}</h3><span class="submission-count">${report.total} submissions</span></header>
    <h4>Aggregated totals</h4><div class="rating-totals">
    ${report.questions.slice(0, 7).map((question, i) => `<section class="question-total"><h5>${esc(question)}</h5>
      <table><thead><tr><th scope="col">Response</th><th scope="col">Count</th></tr></thead><tbody>
      ${[5, 4, 3, 2, 1].map(rating => `<tr><td>${esc(ratingLabel(i, rating))}</td><td>${report.ratings[i][rating - 1]}</td></tr>`).join('')}
      </tbody></table></section>`).join('')}</div>
    ${report.questions.slice(7).map((question, i) => `<section class="written-question"><h4>${esc(question)}</h4>
      ${report.comments[i].length ? `<ul class="written-responses" tabindex="0" aria-label="Written responses">${report.comments[i].map(comment => `<li>${esc(comment)}</li>`).join('')}</ul>` : '<p>No written responses.</p>'}</section>`).join('')}
    <header class="raw-heading"><h4>Raw submissions</h4><a class="report-export" href="/api/admin/learning/responses.csv?${exportQuery}">Export CSV</a></header>
    <div class="raw-submissions" tabindex="0" aria-label="Raw anonymous submissions"><table><thead><tr>${report.questions.map(q => `<th scope="col">${esc(q)}</th>`).join('')}<th scope="col">Month</th></tr></thead>
    <tbody>${report.responses.map(row => `<tr>${Array.from({ length: 9 }, (_, i) => `<td>${esc(i < 7 ? ratingLabel(i, row.answers[`q${i + 1}`]) : row.answers[`q${i + 1}`] || 'No comment')}</td>`).join('')}<td>${esc(row.month)}</td></tr>`).join('')}</tbody></table>
    ${report.total ? '' : '<p>No submissions yet.</p>'}</div></section>`;
}
function renderResponsePanels() {
  const search = $('#responseSearch').value.trim().toLowerCase();
  const matching = responseReports.filter(report => report.title.toLowerCase().includes(search));
  $('#responseList').innerHTML = matching.length ? matching.map(reportMarkup).join('') : '<p>No materials match this search.</p>';
  document.querySelectorAll('.written-responses').forEach(list => {
    if (list.children.length > 5) list.style.maxHeight = `${list.children[5].offsetTop - list.children[0].offsetTop}px`;
  });
  for (const option of $('#responseLecture').options) {
    option.hidden = Boolean(option.value && !option.textContent.toLowerCase().includes(search));
  }
}
$('#responseSearch').addEventListener('input', renderResponsePanels);
async function loadResponses() {
  const thisGeneration = ++generation;
  $('#responseStatus').className = 'message';
  $('#responseStatus').textContent = 'Loading anonymous responses...';
  exportLink();
  try {
    const data = await request(`/api/admin/learning/response-summary?${query()}`);
    if (generation !== thisGeneration) return;
    const selected = $('#responseLecture').value;
    $('#responseLecture').innerHTML = '<option value="">All lectures</option>' + data.lectures.map(l => `<option value="${esc(l.lecture_key)}">${esc(l.lecture_title)}</option>`).join('');
    $('#responseLecture').value = selected;
    responseReports = data.summaries;
    renderResponsePanels();
    $('#responseStatus').textContent = `${data.total} anonymous response${data.total === 1 ? '' : 's'}.`;
    $('#responsePagination').hidden = true;
    document.querySelectorAll('.written-responses').forEach(list => {
      if (list.children.length > 5) list.style.maxHeight = `${list.children[5].offsetTop - list.children[0].offsetTop}px`;
    });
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

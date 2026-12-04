const $ = selector => document.querySelector(selector);
const key = new URLSearchParams(location.search).get('lecture');
let evaluation;
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
async function request(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(45000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed. Please try again.');
  return data;
}
function complete(certificate) {
  $('#evaluationForm').hidden = true;
  $('#completion').hidden = false;
  $('#pageStatus').textContent = '';
  $('#completionDate').textContent = `Completed ${new Date(certificate.completedAt).toLocaleDateString('en-US', { timeZone: 'America/New_York', dateStyle: 'long' })}`;
  $('#downloadCertificate').href = certificate.downloadUrl;
}
async function load() {
  try {
    if (!key) throw new Error('Choose a lecture from the workshop materials.');
    evaluation = await request(`/api/learning/lectures/${encodeURIComponent(key)}/evaluation/open`);
    $('#lectureTitle').textContent = evaluation.lecture.title;
    $('#speaker').textContent = evaluation.lecture.speaker;
    if (evaluation.completion) { complete(evaluation.completion); return; }
    $('#questions').innerHTML = evaluation.questions.map((question, index) => {
      const number = index + 1;
      if (number > 7) return `<div class="written-question"><label for="q${number}">${number}. ${escape(question)}</label><textarea id="q${number}" name="q${number}" maxlength="5000" rows="5"></textarea></div>`;
      const endpoints = number === 1 || number === 6 ? ['Poor', 'Excellent'] : number === 7 ? ['Definitely Not', 'Definitely Yes'] : ['Strongly Disagree', 'Strongly Agree'];
      return `<fieldset><legend><span class="required" aria-hidden="true">*</span> ${number}. ${escape(question)}</legend>
        <div class="rating-scale"><span class="scale-label">${endpoints[0]}</span>
        ${[1, 2, 3, 4, 5].map(value => `<label class="rating-choice"><span>${value}</span><input type="radio" name="q${number}" value="${value}" required aria-label="${value}${value === 1 ? ' - ' + endpoints[0] : value === 5 ? ' - ' + endpoints[1] : ''}" /></label>`).join('')}
        <span class="scale-label">${endpoints[1]}</span></div></fieldset>`;
    }).join('');
    const needsName = !evaluation.certificateName;
    $('#certificateNameSection').hidden = !needsName;
    $('#certificateName').required = needsName;
    $('#confirmName').required = needsName;
    $('#certificateName').value = evaluation.proposedName || '';
    $('#savedName').hidden = needsName;
    $('#savedName').textContent = `Your certificate will be issued to ${evaluation.certificateName}.`;
    $('#pageStatus').textContent = '';
    $('#evaluationForm').hidden = false;
  } catch (error) {
    $('#pageStatus').textContent = `${error.message} Return to the workshop materials to sign in or open the video.`;
    $('#pageStatus').className = 'error';
  }
}
$('#evaluationForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#submitButton');
  if (button.disabled) return;
  button.disabled = true;
  $('#submitStatus').className = '';
  $('#submitStatus').textContent = 'Saving your evaluation and preparing your certificate...';
  const data = new FormData(event.currentTarget);
  const answers = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`q${i + 1}`, i < 7 ? Number(data.get(`q${i + 1}`)) : String(data.get(`q${i + 1}`) || '')]));
  try {
    const result = await request(`/api/learning/lectures/${encodeURIComponent(key)}/evaluation`, { answers, revision: evaluation.lecture.revision, certificateName: $('#certificateName').value });
    complete(result.completion);
    $('#completion').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) {
    $('#submitStatus').className = 'error';
    $('#submitStatus').textContent = error.name === 'TimeoutError' ? 'The request timed out. Try submitting again; duplicate submissions will not create duplicate evaluations or certificates.' : error.message;
  } finally { button.disabled = false; }
});
load();

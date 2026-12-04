import { randomUUID, createHash } from 'node:crypto';
import { query, withTransaction } from './db.js';
import { getVirtualLibrary } from './library.js';
import { createCertificate, proposedCertificateName, validateCertificateName } from './certificates.js';
import { EVALUATION_VERSION, evaluationQuestions, validateAnswers } from './evaluation-template.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const isVideo = item => Boolean(item.embedUrl) || ['video', 'recording'].includes(String(item.type).toLowerCase());
export async function lectureByKey(key) {
  const library = await getVirtualLibrary();
  const section = library.sections.find(section => section.lectureKey === key);
  if (!section) throw fail('This lecture is not available.', 404);
  const videos = section.items.filter(isVideo);
  const evaluations = section.items.filter(item => item.type === 'evaluation');
  const speaker = String(videos[0]?.speaker || section.presenter || '').split(/\s+[–—]\s*|\s+-\s+/)[0].trim();
  return { ...section, videos, evaluations, speaker,
    revision: createHash('sha256').update(JSON.stringify([section.name, speaker, EVALUATION_VERSION])).digest('hex') };
}
async function activity(db, userId, lecture, type, material = null, occurredAt = new Date()) {
  await db.query(`INSERT INTO rws_learning_activity
    (id,user_id,lecture_key,lecture_title,material_id,material_title,event_type,occurred_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
  [randomUUID(), userId, lecture.lectureKey, lecture.name, material?.id || null, material?.title || null, type, occurredAt]);
}
const database = { query };
function publicCompletion(row) {
  return row ? { id: row.id, lectureKey: row.lecture_key, lectureTitle: row.lecture_title,
    certificateName: row.certificate_name, completedAt: row.completed_at, issuedAt: row.issued_at,
    downloadUrl: `/api/learning/certificates/${row.id}` } : null;
}
const completionColumns = 'id,lecture_key,lecture_title,certificate_name,completed_at,issued_at';
export async function learningProgress(user) {
  const [opened, completed] = await Promise.all([
    query("SELECT lecture_key, MIN(occurred_at) AS opened_at FROM rws_learning_activity WHERE user_id=$1 AND event_type='video_opened' GROUP BY lecture_key", [user.id]),
    query(`SELECT ${completionColumns} FROM rws_lecture_completions WHERE user_id=$1 ORDER BY completed_at DESC`, [user.id]),
  ]);
  return { certificateName: user.certificate_name || '',
    opened: Object.fromEntries(opened.rows.map(row => [row.lecture_key, row.opened_at])),
    completions: completed.rows.map(publicCompletion) };
}
export async function openMaterial(user, key, itemId) {
  const lecture = await lectureByKey(key);
  const material = lecture.items.find(item => item.id === String(itemId) && item.type !== 'evaluation');
  if (!material) throw fail('This material is not available.', 404);
  await activity(database, user.id, lecture, isVideo(material) ? 'video_opened' : 'material_opened', material);
  return { url: material.url, embedUrl: material.embedUrl, video: isVideo(material) };
}
async function assertUnlocked(db, userId, key) {
  const opened = await db.query("SELECT 1 FROM rws_learning_activity WHERE user_id=$1 AND lecture_key=$2 AND event_type='video_opened' LIMIT 1", [userId, key]);
  if (!opened.rows.length) throw fail('Open this lecture’s video before completing its evaluation.', 403);
}
export async function openEvaluation(user, key) {
  const lecture = await lectureByKey(key);
  if (lecture.videos.length !== 1 || !lecture.evaluations.length || !lecture.speaker) throw fail('This lecture needs its video and speaker checked by SEMCME before evaluation is available.', 409);
  await assertUnlocked(database, user.id, key);
  const existing = await query(`SELECT ${completionColumns} FROM rws_lecture_completions WHERE user_id=$1 AND lecture_key=$2`, [user.id, key]);
  if (!existing.rows.length) await activity(database, user.id, lecture, 'evaluation_opened');
  return { lecture: { key, title: lecture.name, speaker: lecture.speaker, revision: lecture.revision },
    questions: evaluationQuestions(lecture.speaker), completion: publicCompletion(existing.rows[0]),
    certificateName: user.certificate_name || '', proposedName: proposedCertificateName(user) };
}
export async function submitEvaluation(user, key, input) {
  const lecture = await lectureByKey(key);
  if (lecture.videos.length !== 1 || !lecture.evaluations.length || !lecture.speaker) throw fail('This lecture is not ready for evaluation.', 409);
  return withTransaction(async client => {
    // Serializes duplicate submits and first-name confirmations across browser tabs.
    const current = (await client.query('SELECT * FROM rws_users WHERE id=$1 FOR UPDATE', [user.id])).rows[0];
    const existing = (await client.query(`SELECT ${completionColumns} FROM rws_lecture_completions WHERE user_id=$1 AND lecture_key=$2`, [user.id, key])).rows[0];
    if (existing) return { completion: publicCompletion(existing), alreadyCompleted: true };
    await assertUnlocked(client, user.id, key);
    if (input.revision !== lecture.revision) throw fail('This evaluation has changed. Reopen it before submitting.', 409);
    const opened = await client.query("SELECT 1 FROM rws_learning_activity WHERE user_id=$1 AND lecture_key=$2 AND event_type='evaluation_opened' LIMIT 1", [user.id, key]);
    if (!opened.rows.length) throw fail('Open the evaluation before submitting it.', 403);
    const answers = validateAnswers(input.answers);
    const name = current.certificate_name || validateCertificateName(input.certificateName);
    const completedAt = new Date();
    const pdf = await createCertificate({ name, title: lecture.name, completedAt });
    const issuedAt = new Date();
    if (!current.certificate_name) await client.query('UPDATE rws_users SET certificate_name=$2,certificate_name_confirmed_at=$3 WHERE id=$1', [user.id, name, completedAt]);
    const id = randomUUID();
    const saved = (await client.query(`INSERT INTO rws_lecture_completions
      (id,user_id,lecture_key,lecture_title,speaker,certificate_name,completed_at,issued_at,certificate_pdf,template_version)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${completionColumns}`,
    [id, user.id, key, lecture.name, lecture.speaker, name, completedAt, issuedAt, pdf, EVALUATION_VERSION])).rows[0];
    await client.query(`INSERT INTO rws_evaluation_responses
      (id,lecture_key,lecture_title,speaker,response_month,template_version,answers)
      VALUES ($1,$2,$3,$4,date_trunc('month',$5::timestamptz AT TIME ZONE 'America/New_York')::date,$6,$7::jsonb)`,
    [randomUUID(), key, lecture.name, lecture.speaker, completedAt, EVALUATION_VERSION, JSON.stringify(answers)]);
    await activity(client, user.id, lecture, 'evaluation_completed', null, completedAt);
    await activity(client, user.id, lecture, 'certificate_issued', null, issuedAt);
    return { completion: publicCompletion(saved), alreadyCompleted: false };
  });
}
export async function certificateDownload(userId, id, { admin = false } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('Certificate not found.', 404);
  const result = await query('SELECT * FROM rws_lecture_completions WHERE id=$1 AND user_id=$2', [id, userId]);
  const row = result.rows[0];
  if (!row) throw fail('Certificate not found.', 404);
  if (!admin) await activity(database, userId, { lectureKey: row.lecture_key, name: row.lecture_title }, 'certificate_downloaded');
  return Buffer.from(row.certificate_pdf);
}
export async function userLearningHistory(userId) {
  if (!/^\d+$/.test(String(userId))) throw fail('Invalid user.', 400);
  const [events, completions, users] = await Promise.all([
    query('SELECT id,lecture_key,lecture_title,material_title,event_type,occurred_at FROM rws_learning_activity WHERE user_id=$1 ORDER BY occurred_at,id', [userId]),
    query(`SELECT ${completionColumns} FROM rws_lecture_completions WHERE user_id=$1 ORDER BY completed_at DESC`, [userId]),
    query('SELECT certificate_name FROM rws_users WHERE id=$1', [userId]),
  ]);
  if (!users.rows.length) throw fail('User not found.', 404);
  return { certificateName: users.rows[0].certificate_name || '', events: events.rows, completions: completions.rows.map(publicCompletion) };
}
export async function evaluationReport({ lecture = '', month = '', page = 1, exportAll = false } = {}) {
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Choose a valid month.');
  if (typeof lecture !== 'string' || !Number.isSafeInteger(Number(page)) || Number(page) < 1 || Number(page) > 1000000) throw fail('Invalid report filter.');
  const params = [lecture, month ? `${month}-01` : null];
  const where = "WHERE ($1='' OR lecture_key=$1) AND ($2::date IS NULL OR response_month=$2::date)";
  const count = Number((await query(`SELECT COUNT(*) AS total FROM rws_evaluation_responses ${where}`, params)).rows[0].total);
  const limit = exportAll ? '' : ' LIMIT 50 OFFSET $3';
  const rows = await query(`SELECT id,lecture_key,lecture_title,speaker,to_char(response_month,'YYYY-MM') AS month,template_version,answers FROM rws_evaluation_responses ${where} ORDER BY lecture_title,response_month DESC,id${limit}`, exportAll ? params : [...params, (Math.max(1, Number(page) || 1) - 1) * 50]);
  const lectures = (await query('SELECT DISTINCT lecture_key,lecture_title FROM rws_evaluation_responses ORDER BY lecture_title')).rows;
  return { total: count, responses: rows.rows, lectures };
}
export async function evaluationSummary(filters = {}) {
  const report = await evaluationReport({ ...filters, exportAll: true });
  const library = await getVirtualLibrary();
  const groups = new Map(library.sections.filter(s => s.items.some(i => i.type === 'evaluation')).map(s => [s.lectureKey, {
    key: s.lectureKey, title: s.name, speaker: String(s.presenter || '').split(/\s+[\u2013\u2014-]\s*/)[0], responses: []
  }]));
  for (const row of report.responses) {
    if (!groups.has(row.lecture_key)) groups.set(row.lecture_key, { key: row.lecture_key, title: row.lecture_title, speaker: row.speaker, responses: [] });
    groups.get(row.lecture_key).responses.push(row);
  }
  const lectures = [...groups.values()].map(g => ({ lecture_key: g.key, lecture_title: g.title }));
  const summaries = [...groups.values()].filter(g => !filters.lecture || g.key === filters.lecture).map(g => ({
    ...g, questions: evaluationQuestions(g.speaker), total: g.responses.length,
    ratings: Array.from({ length: 7 }, (_, i) => Array.from({ length: 5 }, (_, j) => g.responses.filter(r => r.answers[`q${i + 1}`] === j + 1).length)),
    comments: [8, 9].map(i => g.responses.map(r => r.answers[`q${i}`]).filter(text => text?.trim()))
  }));
  return { total: report.total, lectures, summaries };
}
export async function completionReport() {
  return (await query(`SELECT u.full_name,u.email,c.lecture_title,c.certificate_name,c.completed_at,c.issued_at,
    (SELECT MIN(a.occurred_at) FROM rws_learning_activity a WHERE a.user_id=c.user_id AND a.lecture_key=c.lecture_key AND a.event_type='video_opened') AS video_opened_at,
    (SELECT MIN(a.occurred_at) FROM rws_learning_activity a WHERE a.user_id=c.user_id AND a.lecture_key=c.lecture_key AND a.event_type='evaluation_opened') AS evaluation_opened_at
    FROM rws_lecture_completions c JOIN rws_users u ON u.id=c.user_id ORDER BY c.completed_at DESC`)).rows;
}
export function csv(rows) {
  const cell = value => {
    let text = value instanceof Date ? value.toISOString() : String(value ?? '');
    if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}

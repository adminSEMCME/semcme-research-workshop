import { Router } from 'express';
import { learningProgress, openMaterial, openEvaluation, submitEvaluation, certificateDownload,
  userLearningHistory, evaluationSummary, evaluationReport, completionReport, csv } from './learning.js';

const route = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const noCache = (req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); };
export function installLearningRoutes(app, { requireDatabase, requireSession, requireCurrentRegistration, requireAdmin }) {
  const participant = Router();
  participant.use(noCache, requireDatabase, requireSession, requireCurrentRegistration);
  participant.get('/progress', route(async (req, res) => res.json(await learningProgress(req.user))));
  participant.post('/lectures/:key/materials/:item/open', route(async (req, res) => res.json(await openMaterial(req.user, req.params.key, req.params.item))));
  participant.post('/lectures/:key/evaluation/open', route(async (req, res) => res.json(await openEvaluation(req.user, req.params.key))));
  participant.post('/lectures/:key/evaluation', route(async (req, res) => res.json(await submitEvaluation(req.user, req.params.key, req.body || {}))));
  participant.get('/certificates/:id', route(async (req, res) => {
    const pdf = await certificateDownload(req.user.id, req.params.id);
    res.type('pdf').attachment('SEMCME-lecture-certificate.pdf').send(pdf);
  }));
  app.use('/api/learning', participant);

  const admin = Router();
  admin.use(noCache, requireDatabase, requireAdmin);
  admin.get('/users/:id', route(async (req, res) => res.json(await userLearningHistory(req.params.id))));
  admin.get('/users/:userId/certificates/:id', route(async (req, res) => {
    if (!/^\d+$/.test(req.params.userId)) return res.status(400).json({ error: 'Invalid user.' });
    const pdf = await certificateDownload(req.params.userId, req.params.id, { admin: true });
    res.type('pdf').attachment('SEMCME-lecture-certificate.pdf').send(pdf);
  }));
  admin.get('/response-summary', route(async (req, res) => res.json(await evaluationSummary({ lecture: req.query.lecture, month: req.query.month }))));
  admin.get('/responses', route(async (req, res) => res.json(await evaluationReport({ lecture: req.query.lecture, month: req.query.month, page: req.query.page }))));
  admin.get('/responses.csv', route(async (req, res) => {
    const report = await evaluationReport({ ...req.query, exportAll: true });
    res.type('text/csv').attachment('lecture-evaluation-responses.csv').send(csv([
      ['Lecture', 'Speaker', 'Month', 'Template version', 'Q1 Overall experience', 'Q2 Scope and content', 'Q3 Understanding', 'Q4 Speaker', 'Q5 Level', 'Q6 Quality', 'Q7 Recommend', 'Q8 Comments', 'Q9 Future topics'],
      ...report.responses.map(row => [row.lecture_title, row.speaker, row.month, row.template_version,
        ...Array.from({ length: 9 }, (_, i) => row.answers[`q${i + 1}`])]),
    ]));
  }));
  admin.get('/completions.csv', route(async (req, res) => {
    const rows = await completionReport();
    res.type('text/csv').attachment('lecture-completions.csv').send(csv([
      ['Name', 'Email', 'Lecture', 'Certificate name', 'Video first opened (UTC)', 'Evaluation first opened (UTC)', 'Completed (UTC)', 'Certificate issued (UTC)'],
      ...rows.map(row => [row.full_name, row.email, row.lecture_title, row.certificate_name, row.video_opened_at, row.evaluation_opened_at, row.completed_at, row.issued_at]),
    ]));
  }));
  app.use('/api/admin/learning', admin);
}

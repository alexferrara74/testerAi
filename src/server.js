import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig, publicConfig, takeAdjustments, ROOT } from './config.js';
import * as G from './git.js';
import { analyze, PHASES, listReports, getReport, setChecked, setReviewState, saveExplain, toMarkdown } from './analyzer.js';
import { diagnose, listModels, explainChange, minAnalysisTokens } from './ai.js';
import { sdkStatus } from './copilot.js';
import { readUsage, setUsed } from './usage.js';
import { allowedDestinations, readEgressLog } from './privacy.js';
import { pdfToText, distill } from './docs.js';

const PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const jobs = new Map();

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok, ko) => {
  let b = ''; req.on('data', (c) => { b += c; if (b.length > 8e6) { ko(new Error('payload troppo grande')); req.destroy(); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { ko(new Error('JSON non valido')); } });
});
// Documenti in ingresso: testo oppure PDF (base64) -> testo, tutto in locale.
function prepDocs(list) {
  const docs = [], warnings = [];
  for (const d of (Array.isArray(list) ? list : []).slice(0, 20)) {
    const name = String(d.name || 'doc').slice(0, 80); let text = '';
    if (d.b64 || /\.pdf$/i.test(name)) { const r = pdfToText(Buffer.from(String(d.b64 || ''), 'base64')); text = r.text; if (r.warning) warnings.push(`${name}: ${r.warning}`); }
    else text = String(d.text || '').slice(0, 400000);
    if (text.trim()) docs.push({ name, text });
  }
  return { docs, warnings };
}
const repoOf = (p) => {
  const r = path.resolve(String(p || ''));
  if (!fs.existsSync(r) || !G.isGitRepo(r)) throw new Error('Non e\' un repository git: ' + r);
  return r;
};

export function createServer() {
  return http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      // Anti DNS-rebinding: accetta solo Host locali (o quello esplicitamente servito)
      const hh = String(req.headers.host || '').replace(/:\d+$/, '');
      if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hh) && hh !== (process.env.HOST || '')) return send(res, 403, { error: 'host non consentito' });
      // Difesa CSRF/DNS-rebinding: l'API accede al filesystem locale.
      const origin = req.headers.origin;
      if (u.pathname.startsWith('/api/') && origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'origin non consentito' });

      if (req.method === 'GET' && u.pathname === '/api/fs') {
        const p = path.resolve(u.searchParams.get('path') || os.homedir());
        const dirs = fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
        return send(res, 200, { path: p, parent: path.dirname(p) === p ? null : path.dirname(p), dirs, isGit: G.isGitRepo(p) });
      }
      if (req.method === 'GET' && u.pathname === '/api/branches') {
        const repo = repoOf(u.searchParams.get('path'));
        const b = await G.listBranches(repo);
        const target = u.searchParams.get('branch') || b.current;
        const d = target ? await G.detectBase(repo, target) : null;
        return send(res, 200, { ...b, suggestedBase: d?.base || null });
      }
      if (req.method === 'PUT' && u.pathname === '/api/usage') { const bb = await readBody(req); setUsed(bb.used, bb.credits); }
      if ((req.method === 'GET' || req.method === 'PUT') && u.pathname === '/api/usage') { const u2 = readUsage(), lim = loadConfig().budget.monthlyTokens; return send(res, 200, { month: u2.month, used: u2.used, limit: lim, remaining: Math.max(0, lim - u2.used), calls: u2.calls, aiu: u2.aiu || 0, minPerAnalysis: minAnalysisTokens(loadConfig()), unit: loadConfig().budget.unit, credits: { used: u2.credits || 0, limit: loadConfig().budget.monthlyCredits, remaining: Math.max(0, loadConfig().budget.monthlyCredits - (u2.credits || 0)) }, creditsPerUnit: loadConfig().budget.creditsPerUnit }); }
      if (req.method === 'GET' && u.pathname === '/api/privacy') {
        const mask = (x) => (x ? x.replace(/\/\/[^@/]*@/, '//***@') : ''); const pe = process.env;
        return send(res, 200, { ...allowedDestinations(), proxyEnv: mask(pe.HTTPS_PROXY || pe.https_proxy || pe.HTTP_PROXY || pe.http_proxy || ''), caEnv: pe.NODE_EXTRA_CA_CERTS || '', dataDir: (await import('./config.js')).DATA, log: readEgressLog(50) });
      }
      if (req.method === 'GET' && u.pathname === '/api/copilot/status') return send(res, 200, await sdkStatus());
      if (req.method === 'POST' && u.pathname === '/api/models') {
        try { return send(res, 200, { ok: true, models: await listModels(loadConfig().ai) }); }
        catch (e) { return send(res, 200, { ok: false, error: e.message, hint: e.hint || '' }); }
      }
      if (u.pathname === '/api/config') {
        if (req.method === 'GET') return send(res, 200, publicConfig());
        if (req.method === 'PUT') { const saved = saveConfig(await readBody(req)); return send(res, 200, { ...publicConfig(saved), adjusted: takeAdjustments() }); }
      }
      if (req.method === 'POST' && u.pathname === '/api/config/test') {
        const steps = await diagnose(loadConfig());
        return send(res, 200, { ok: steps.every((x) => x.ok), steps });
      }
      if (req.method === 'POST' && u.pathname === '/api/analyze') {
        const b = await readBody(req);
        const repo = repoOf(b.path);
        const id = Math.random().toString(36).slice(2);
        const job = { status: 'running', phase: 'collect', detail: '', phases: PHASES, started: Date.now(), reportId: null, error: null };
        jobs.set(id, job);
        const { docs } = prepDocs(b.docs); const note = String(b.note || '').slice(0, 8000);
        analyze({ repo, branch: b.branch, base: b.base, docs, note, useAI: b.useAI !== false, onProgress: (k, d) => { job.phase = k; job.detail = d || ''; } })
          .then((r) => { job.status = 'done'; job.reportId = r.id; }).catch((e) => { job.status = 'error'; job.error = e.message; });
        return send(res, 202, { job: id });
      }
      if (req.method === 'GET' && u.pathname.startsWith('/api/jobs/')) {
        const j = jobs.get(u.pathname.split('/').pop());
        return j ? send(res, 200, j) : send(res, 404, { error: 'job inesistente' });
      }
      if (req.method === 'POST' && u.pathname === '/api/docs/preview') { // anteprima locale: cosa verrebbe estratto (0 token, nessuna rete)
        const b = await readBody(req); const { docs, warnings } = prepDocs(b.docs); const d = distill(docs);
        return send(res, 200, { docs: docs.map((x) => x.name), rules: d.rules.length, sample: d.rules.slice(0, 6).map((r) => `${r.id} ${r.text}`), warnings });
      }
      if (req.method === 'GET' && u.pathname === '/api/reports') return send(res, 200, listReports());
      let m;
      if ((m = u.pathname.match(/^\/api\/reports\/([\w-]+)(\.md)?$/)) && req.method === 'GET') {
        const r = getReport(m[1]);
        return m[2] ? send(res, 200, toMarkdown(r), 'text/markdown; charset=utf-8') : send(res, 200, r);
      }
      if ((m = u.pathname.match(/^\/api\/reports\/([\w-]+)\/check$/)) && req.method === 'POST') {
        const b = await readBody(req);
        return send(res, 200, setChecked(m[1], b.item, b.checked));
      }
      if ((m = u.pathname.match(/^\/api\/reports\/([\w-]+)\/review$/)) && req.method === 'POST') {
        const b = await readBody(req);
        return send(res, 200, setReviewState(m[1], Array.isArray(b.keys) ? b.keys.map(String) : [], b.state, b.note));
      }
      if ((m = u.pathname.match(/^\/api\/reports\/([\w-]+)\/explain$/)) && req.method === 'POST') {
        const b = await readBody(req); const cfg = loadConfig(); const r = getReport(m[1]); const it = r.review.items.find((x) => x.key === String(b.key));
        if (!it) throw new Error('voce non trovata');
        if (cfg.privacy.offline) throw new Error('Modalità offline attiva');
        if (!cfg.ai.enabled || !cfg.ai.model) throw new Error('AI non configurata: collega un provider e scegli il modello in Configurazione');
        if (!cfg.privacy.sendCode) throw new Error('«Solo metadati» attivo: la spiegazione richiede di inviare le righe di codice (Configurazione → Privacy)');
        const rules = (r.docs?.rulesText || []).map((x) => ({ ...x, kw: (x.text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z][a-z0-9_]{3,}/g) || []) }));
        const ex = await explainChange(cfg, it, { brief: r.docs?.brief || '', rules });
        return send(res, 200, saveExplain(m[1], it.key, ex).aiExplain);
      }
      if (u.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });

      const f = path.join(PUB, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
    } catch (e) { send(res, 400, { error: e.message }); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 4377, host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => console.log(`testerAi su http://${host}:${port}`));
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Dati (report, cache, chiavi) FUORI dal repository del progetto: non possono finire in un commit.
export const DATA = process.env.TESTERAI_DATA || path.join(os.homedir(), '.testerai');
const FILE = path.join(DATA, 'config.json');

export const DEFAULTS = {
  ai: {
    enabled: false,
    provider: 'openai',          // openai (compatibile: Copilot/Azure/gateway aziendale) | anthropic | ollama
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    authHeader: 'Authorization', // es. "api-key" per Azure
    authScheme: 'Bearer',        // vuoto = solo chiave
    extraHeaders: {},
    apiVersion: '',              // Azure: ?api-version=
    temperature: 0,
    timeoutMs: 60000,
  },
  budget: {
    unit: 'tokens',              // unita' della QUOTA: 'tokens' oppure 'credits' (crediti Copilot riportati dall'SDK). In 'credits' i token restano solo come dimensione delle chiamate
    monthlyCredits: 1900,        // quota mensile in crediti (unit='credits')
    perAnalysisCredits: 10,      // tetto di crediti per una singola analisi (unit='credits')
    creditsPerUnit: 1,           // calibrazione: crediti GitHub per 1 unita' AI riportata dall'SDK (da verificare sul contatore GitHub)
    strategy: 'guided',          // guided = UNA chiamata compatta guidata dal documento | detailed = una chiamata per impatto + triage
    monthlyTokens: 2000,         // TETTO MENSILE aziendale totale (input+output, tutte le analisi)
    perAnalysisTokens: 500,      // quota massima spendibile da una singola analisi (poche centinaia)
    maxContextTokens: 600,       // dimensione massima di una singola chiamata
    explainTokens: 400,          // tetto per UNA spiegazione AI richiesta dall'utente (input+output), entro la quota mensile
    maxOutputTokens: 80,         // risposta minima: solo le modifiche NON ok
    maxCalls: 2,                 // chiamate AI max per analisi (1 + un eventuale approfondimento)
    maxRounds: 1,                // approfondimenti richiesti dal modello (su una modifica gia' inviata)
    docTokens: 200,              // quota massima per regole del documento + note del box
    cache: true,
  },
  privacy: {
    offline: false,             // blocca QUALSIASI connessione in uscita (analisi solo statica)
    sendDocs: true,             // consente di inviare all'AI le regole pertinenti del documento e le note del box (mai il documento intero)
    sendCode: true,             // false = all'AI vanno solo metadati, mai righe di codice
    redactSecrets: true,        // oscura chiavi/token/password/email/IP prima di ogni invio
    proxyUrl: '',               // proxy aziendale (es. http://utente:pwd@proxy:8080); vuoto = usa HTTPS_PROXY/HTTP_PROXY dell'ambiente
    caFile: '',                 // certificato CA aziendale (PEM) se la rete ispeziona TLS; la verifica NON viene mai disattivata
    allowHttp: false,           // consente http non cifrato verso host non locali
  },
  analysis: {
    maxFilesDetail: 300,
    includeWorktree: false,      // false = SOLO i commit del branch (default). true = include anche le modifiche locali non committate
    impact: { enabled: true, maxDepth: 6, maxNodes: 150, maxItems: 80, callees: false }, // callees=false: l'AI vede solo il metodo e i suoi chiamanti // risalita chiamanti -> endpoint (0 token)
    maxCommits: 100,
    maxReviewItems: 500,
    cve: { enabled: false, osvUrl: 'https://api.osv.dev', cacheHours: 24, timeoutMs: 10000 },
    maxHunkLinesPerFile: 150,
    ignorePaths: ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'dist/', 'build/', 'node_modules/', '.min.'],
  },
};

const merge = (a, b) => {
  const o = { ...a };
  for (const k of Object.keys(b || {})) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? merge(a[k], b[k]) : b[k];
  return o;
};

export function loadConfig() {
  let c = DEFAULTS;
  try { c = merge(DEFAULTS, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { /* default */ }
  if (process.env.TESTERAI_API_KEY) c = merge(c, { ai: { apiKey: process.env.TESTERAI_API_KEY } });
  return c;
}

const numF = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 1e4) / 1e4)) : d; };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };

// Minimi sotto i quali l'AI non riesce a partire: la configurazione NON puo' scendere sotto questi valori.
export const LIMITS = { systemTokens: 125, minOutput: 40, maxOutput: 190, contentTokens: 90, explainMin: 300 };
export const minAnalysis = (out = 80) => LIMITS.systemTokens + out + 8 + LIMITS.contentTokens;
let adjusted = [];
export const takeAdjustments = () => { const a = adjusted; adjusted = []; return a; };

export function saveConfig(patch) {
  const cur = loadConfig();
  if (patch.ai && patch.ai.apiKey === '********') delete patch.ai.apiKey; // il FE non ritrasmette il segreto
  const next = merge(cur, patch);
  next.ai.provider = ['openai', 'anthropic', 'ollama', 'copilot'].includes(next.ai.provider) ? next.ai.provider : 'openai';
  if (typeof next.ai.extraHeaders === 'string') { try { next.ai.extraHeaders = JSON.parse(next.ai.extraHeaders || '{}'); } catch { throw new Error('extraHeaders non e\' JSON valido'); } }
  next.privacy.proxyUrl = String(next.privacy.proxyUrl || '').trim(); next.privacy.caFile = String(next.privacy.caFile || '').trim();
  delete next.ai.copilotAutoToken; // rimosso: il token si inserisce solo a mano
  next.budget.strategy = next.budget.strategy === 'detailed' ? 'detailed' : 'guided';
  for (const k of ['offline', 'sendDocs', 'sendCode', 'redactSecrets', 'allowHttp']) next.privacy[k] = !!next.privacy[k];
  next.analysis.cve.cacheHours = num(next.analysis.cve.cacheHours, 0, 720, 24);
  next.analysis.cve.timeoutMs = num(next.analysis.cve.timeoutMs, 1000, 60000, 10000);
  next.analysis.includeWorktree = !!next.analysis.includeWorktree; next.analysis.impact.enabled = !!next.analysis.impact.enabled; next.analysis.impact.callees = !!next.analysis.impact.callees;
  next.analysis.impact.maxDepth = num(next.analysis.impact.maxDepth, 1, 12, 6); next.analysis.impact.maxNodes = num(next.analysis.impact.maxNodes, 10, 1000, 150); next.analysis.impact.maxItems = num(next.analysis.impact.maxItems, 5, 500, 80);
  next.analysis.maxReviewItems = num(next.analysis.maxReviewItems, 20, 5000, 500);
  next.analysis.maxCommits = num(next.analysis.maxCommits, 1, 1000, 100);
  const b = next.budget; const req = { ...b }; adjusted = [];
  const out = num(b.maxOutputTokens, LIMITS.minOutput, LIMITS.maxOutput, 80); const minA = minAnalysis(out);
  const changed = (k) => Number(req[k]) !== Number(cur.budget[k]);
  // Catena mese >= analisi >= chiamata. Vince il campo che l'utente ha appena MODIFICATO: gli altri si adeguano
  // (prima un valore piu' alto veniva riportato in silenzio al campo piu' basso, es. sempre 150).
  let ctx = num(b.maxContextTokens, minA, 1e9, 600), per = num(b.perAnalysisTokens, minA, 1e9, 500), mon = num(b.monthlyTokens, minA, 1e9, 2000);
  if (changed('maxContextTokens')) { per = Math.max(per, ctx); mon = Math.max(mon, per); }
  else if (changed('perAnalysisTokens')) { ctx = Math.min(ctx, per); mon = Math.max(mon, per); }
  else if (changed('monthlyTokens')) { per = Math.min(per, mon); ctx = Math.min(ctx, per); }
  else { per = Math.min(per, mon); ctx = Math.min(ctx, per); }
  b.unit = b.unit === 'credits' ? 'credits' : 'tokens';
  b.monthlyCredits = numF(b.monthlyCredits, 1, 1e7, 1900); b.perAnalysisCredits = numF(b.perAnalysisCredits, 0.01, b.monthlyCredits, 10); b.creditsPerUnit = numF(b.creditsPerUnit, 0.0001, 1000, 1);
  if (b.unit === 'credits') ctx = num(b.maxContextTokens, minA, 200000, 600); // in crediti la dimensione della chiamata non e' legata alla quota in token
  b.maxOutputTokens = out; b.maxContextTokens = ctx; b.perAnalysisTokens = per; b.monthlyTokens = mon;
  b.explainTokens = b.unit === 'credits' ? num(b.explainTokens, LIMITS.explainMin, 200000, 400) : num(b.explainTokens, Math.min(LIMITS.explainMin, mon), mon, 400);
  const NAMES = { monthlyTokens: 'Quota mensile', perAnalysisTokens: 'Max per analisi', maxContextTokens: 'Max per chiamata', maxOutputTokens: 'Output max', explainTokens: 'Max per spiegazione AI' };
  for (const [k, label] of Object.entries(NAMES)) if (!(b.unit === 'credits' && ['monthlyTokens', 'perAnalysisTokens'].includes(k)) && Number.isFinite(Number(req[k])) && Number(req[k]) !== b[k]) adjusted.push(`${label}: ${Math.round(Number(req[k]))} → ${b[k]} (${Number(req[k]) < b[k] ? (['perAnalysisTokens', 'monthlyTokens'].includes(k) && changed('maxContextTokens') || k === 'monthlyTokens' && changed('perAnalysisTokens') ? 'alzato per restare coerente con il campo modificato' : 'minimo consentito') : 'adeguato al campo modificato'})`);
  b.maxCalls = num(b.maxCalls, 1, 50, 2);
  b.maxRounds = num(b.maxRounds, 0, 3, 1);
  b.docTokens = num(b.docTokens, 0, Math.floor(b.maxContextTokens / 2), 200);
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

export function publicConfig(c = loadConfig()) {
  return { ...c, limits: { unit: c.budget.unit, minAnalysis: minAnalysis(c.budget.maxOutputTokens), minExplain: Math.min(LIMITS.explainMin, c.budget.monthlyTokens), minOutput: LIMITS.minOutput, maxOutput: LIMITS.maxOutput }, ai: { ...c.ai, apiKey: c.ai.apiKey ? '********' : '' } };
}

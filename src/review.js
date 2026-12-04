import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.js';
import * as R from './rules.js';
import * as G from './git.js';
import { enclosing, defAt, bodyRange, endpointInLine } from './impact.js';

/* ====================================================================================
 * Revisione modifiche: ogni hunk di ogni commit diventa una voce di checklist.
 * Classificazione 100% statica (0 token): tag di logica inserita + indizi di regressione.
 * ==================================================================================== */
const norm = (s) => s.replace(/\s+/g, '');
const isComment = (t) => /^\s*(\/\/|#|\*|\/\*|\*\/|<!--|--\s|""")/.test(t) || !t.trim();
const count = (lines, re) => lines.reduce((n, l) => n + (re.test(l) ? 1 : 0), 0);
const OPS = ['===', '!==', '<=', '>=', '==', '!=', '&&', '||', '<', '>'];
const ops = (s) => (s.match(/===|!==|<=|>=|==|!=|&&|\|\||<|>/g) || []).join(' ');
const stripLits = (s) => s.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""').replace(/\b\d+(\.\d+)?\b/g, '0').replace(/===|!==|<=|>=|==|!=|&&|\|\||<|>/g, '~').replace(/\s+/g, '');

const T = (id, label, sev, hint) => ({ id, label, sev, hint });

// --- tag per logica INSERITA (cosa ho aggiunto?) ---
const ADDED = [
  { re: /\b(if|else if|elif|switch|case|unless)\b|\?[^:]*:|&&|\|\|/, t: T('logic-cond', 'Nuova condizione', 'info', 'Verifica tutti i rami (anche else/default) e i casi limite (null, vuoto, 0).') },
  { re: /\b(for|while|do)\b\s*[\s({]|\.(forEach|map|reduce|filter|flatMap)\(/, t: T('logic-loop', 'Ciclo / iterazione', 'info', 'Controlla condizione di uscita, off-by-one e costo su insiemi grandi.') },
  { re: /\b(await|async|Promise|setTimeout|setInterval|\.then\(|Thread|synchronized|goroutine|go func|Task\.Run)\b/, t: T('logic-async', 'Asincronia / concorrenza', 'low', 'Verifica ordine di esecuzione, race condition, errori non gestiti e timeout.') },
  { re: /\b(try|catch|except|rescue|finally|throw|raise)\b|\.catch\(/, t: T('logic-err', 'Gestione errori', 'info', 'Controlla che l\'errore non venga ingoiato e che il chiamante lo gestisca.') },
  { re: /\b(fetch|axios|XMLHttpRequest|requests\.(get|post)|http\.(get|request)|readFile|writeFile|fs\.|spawn|exec\(|socket|open\()/, t: T('logic-io', 'I/O esterno (rete/file/processi)', 'low', 'Timeout, retry, input non fidato, permessi e cleanup delle risorse.') },
  { re: /\b(SELECT|INSERT|UPDATE|DELETE|MERGE)\b|\.(query|execute|find|findOne|save|update|delete|transaction)\(/i, t: T('logic-db', 'Accesso ai dati', 'low', 'Query parametrizzate, transazioni, indici e impatto su dati esistenti/migrazioni.') },
  { re: /(auth|permission|role|admin|acl|jwt|session|password|crypto|token|csrf|cors)/i, t: T('logic-sec', 'Sicurezza / autorizzazione', 'medium', 'Rivedi con attenzione: controllo accessi, gestione credenziali e superficie d\'attacco.') },
  { re: /(req\.(body|query|params)|request\.(args|form|json|GET|POST)|process\.argv|\binput\()/, t: T('logic-input', 'Input esterno non fidato', 'medium', 'Valida e sanifica prima dell\'uso (tipo, lunghezza, formato).') },
  { re: /\b(timeout|retry|retries|limit|max|min|threshold|ttl|port|interval|size|delay)\w*\s*[:=]\s*[\d"'`]/i, t: T('logic-cfg', 'Soglia / configurazione', 'low', 'Valore cambiato o introdotto: conferma che sia voluto e coerente con gli altri ambienti.') },
  { re: /\bprocess\.env\b|os\.environ|getenv\(/, t: T('logic-env', 'Dipendenza da variabile d\'ambiente', 'low', 'Documenta la variabile e definisci un default sicuro.') },
];

function pushTag(tags, t, detail) { if (!tags.find((x) => x.id === t.id)) tags.push({ ...t, detail: detail || '' }); }

/** Analizza un hunk: tag di logica + indizi di regressione. */
export function classify(file, hunk) {
  const add = hunk.added.map((x) => x.t), rem = hunk.removed.map((x) => x.t);
  const tags = [];
  const addCode = add.filter((l) => !isComment(l)), remCode = rem.filter((l) => !isComment(l));
  const isTest = R.isTestPath(file);

  // 1) solo commenti / spazi / riordino -> banale
  const sameSet = norm(addCode.slice().sort().join('')) === norm(remCode.slice().sort().join(''));
  const trivial = (!addCode.length && !remCode.length) || (addCode.length && sameSet) || (/^\s*(import|from|#include|using|require)\b/.test(addCode[0] || '') && addCode.every((l) => /^\s*(import|from|#include|using|require|export \{)/.test(l)) && remCode.every((l) => /^\s*(import|from|#include|using|require|export \{)/.test(l)));
  if (trivial) return { tags: [T('trivial', addCode.length || remCode.length ? 'Solo formattazione / riordino' : 'Solo commenti / spazi', 'none', '')], trivial: true };

  // 2) logica inserita
  for (const l of addCode) for (const r of ADDED) if (r.re.test(l)) pushTag(tags, r.t);
  const d = add.map((l) => R.defOf(l)).find(Boolean);
  if (d) pushTag(tags, T('logic-fn', 'Nuova funzione / firma', 'info', 'Controlla i chiamanti esistenti e la gestione dei parametri opzionali.'), d.name);

  // 3) possibili regressioni: cosa ho TOLTO senza sostituire?
  const guardRe = /\b(if|assert|require|validate|sanitize|ensure|guard|check|isNaN|typeof)\b|!==?\s*(null|undefined)|===?\s*(null|undefined)|\.length/i;
  const guardRem = count(remCode, guardRe), guardAdd = count(addCode, guardRe);
  if (guardRem > guardAdd) pushTag(tags, T('reg-guard', 'Rimosso controllo / validazione', 'high', 'Un controllo è sparito senza equivalente: verifica che il caso (null, input non valido, limite) non possa più arrivare qui.'), remCode.find((l) => guardRe.test(l))?.trim().slice(0, 100));
  const errRe = /\b(try|catch|except|rescue|finally|throw|raise)\b|\.catch\(/;
  if (count(remCode, errRe) > count(addCode, errRe)) pushTag(tags, T('reg-err', 'Rimossa gestione errori', 'high', 'Un errore prima gestito ora può propagarsi o essere ignorato: controlla i chiamanti.'), remCode.find((l) => errRe.test(l))?.trim().slice(0, 100));
  const secRe = /(auth|permission|role|admin|acl|csrf|authorize|isAllowed|canAccess|verify)/i;
  if (count(remCode, secRe) > count(addCode, secRe)) pushTag(tags, T('reg-auth', 'Rimosso controllo accessi / sicurezza', 'critical', 'Possibile bypass di autorizzazione: ripristina o dimostra che il controllo è spostato altrove.'), remCode.find((l) => secRe.test(l))?.trim().slice(0, 100));
  const resRe = /\b(close|release|dispose|unlock|finally|clearTimeout|clearInterval|removeEventListener|unsubscribe)\b/;
  if (count(remCode, resRe) > count(addCode, resRe)) pushTag(tags, T('reg-res', 'Rimosso rilascio risorse', 'medium', 'Possibile leak (connessioni, timer, listener, lock).'), remCode.find((l) => resRe.test(l))?.trim().slice(0, 100));
  if (count(remCode, /\bawait\b/) > count(addCode, /\bawait\b/) && remCode.length) pushTag(tags, T('reg-await', 'Rimosso await', 'high', 'Il codice non attende più il risultato: race condition o Promise non gestita.'));
  if (isTest && count(remCode, /\b(expect|assert|should|verify)\b/) > count(addCode, /\b(expect|assert|should|verify)\b/)) pushTag(tags, T('reg-test', 'Test indeboliti (meno asserzioni)', 'high', 'Meno verifiche di prima: il test protegge ancora il comportamento?'));
  if (isTest && count(addCode, /\.(skip|only)\(|@Ignore|xit\(|fit\(/) > 0) pushTag(tags, T('reg-skip', 'Test saltato / focalizzato', 'high', 'Rimuovi .skip/.only prima del merge.'));
  if (rem.length >= 10 && add.length === 0) pushTag(tags, T('reg-del', `Blocco eliminato (${rem.length} righe)`, 'medium', 'Verifica che nessun flusso dipenda ancora da questo codice.'));

  // 4) righe sostituite (stessa struttura, letterali/operatori diversi) -> soglia/operatore cambiato
  if (remCode.length <= 30 && addCode.length <= 30) {
    const used = new Set();
    for (const b of addCode) {
      const i = remCode.findIndex((a, k) => !used.has(k) && norm(a) !== norm(b) && stripLits(a) === stripLits(b));
      if (i < 0) continue; used.add(i); const a = remCode[i];
      const na = a.match(/\b\d+(\.\d+)?\b/g)?.join(',') || '', nb = b.match(/\b\d+(\.\d+)?\b/g)?.join(',') || '';
      const chg = `${a.trim().slice(0, 60)}  →  ${b.trim().slice(0, 60)}`;
      if (ops(a) !== ops(b)) pushTag(tags, T('reg-op', 'Operatore di confronto modificato', 'high', 'Cambio di condizione (es. < → <=, && → ||): controlla i casi limite e i test.'), chg);
      else if (na !== nb) pushTag(tags, T('reg-const', 'Valore / soglia modificato', 'medium', 'Costante cambiata: conferma che sia intenzionale e che i test coprano il nuovo valore.'), chg);
      else pushTag(tags, T('reg-lit', 'Stringa / letterale modificato', 'low', 'Controlla che chiavi, messaggi o path non siano usati altrove.'), chg);
    }
    // operatori booleani cambiati su righe non identiche per struttura
    for (const b of addCode) for (const a of remCode) if (norm(a) !== norm(b) && /&&|\|\|/.test(a + b) && ops(a) !== ops(b) && stripLits(a).replace(/[~&|]+/g, '') === stripLits(b).replace(/[~&|]+/g, '')) pushTag(tags, T('reg-op', 'Logica booleana modificata', 'high', 'Combinazione di condizioni cambiata: ricontrolla la tabella di verità.'), `${a.trim().slice(0, 60)} → ${b.trim().slice(0, 60)}`);
  }
  return { tags, trivial: false };
}

const SEVW = { critical: 5, high: 4, medium: 3, low: 2, info: 1, none: 0 };
const maxSev = (tags) => tags.reduce((m, t) => Math.max(m, SEVW[t.sev] || 0), 0);

export const itemKey = (file, hunk) => crypto.createHash('sha1').update(file + '\n' + hunk.removed.map((x) => norm(x.t)).join('\n') + '\n--\n' + hunk.added.map((x) => norm(x.t)).join('\n')).digest('hex').slice(0, 14);

/* ---- store delle decisioni: sopravvive alle ri-analisi (chiave = contenuto, non commit/riga) ---- */
const storeFile = (repo, branch) => path.join(DATA, 'review', crypto.createHash('sha1').update(repo + '|' + branch).digest('hex').slice(0, 16) + '.json');
export const loadStore = (repo, branch) => { try { return JSON.parse(fs.readFileSync(storeFile(repo, branch), 'utf8')); } catch { return {}; } };
export const saveStore = (repo, branch, s) => { fs.mkdirSync(path.join(DATA, 'review'), { recursive: true }); fs.writeFileSync(storeFile(repo, branch), JSON.stringify(s)); };

const EFFECT = {
  'logic-cond': 'Aggiunge una diramazione: il comportamento ora dipende da una condizione.', 'logic-loop': 'Introduce o modifica un ciclo: il codice viene ripetuto su più elementi.', 'logic-async': 'Rende il flusso asincrono o concorrente: l\'ordine di esecuzione può cambiare.',
  'logic-err': 'Gestisce o solleva errori: cambia cosa succede quando qualcosa fallisce.', 'logic-io': 'Comunica con l\'esterno (rete, file o processi).', 'logic-db': 'Legge o scrive dati (query / persistenza).', 'logic-sec': 'Tocca autenticazione, autorizzazione o dati sensibili.',
  'logic-input': 'Usa input proveniente dall\'esterno.', 'logic-cfg': 'Imposta una soglia, un limite o una configurazione.', 'logic-env': 'Legge una variabile d\'ambiente.', 'logic-fn': 'Definisce una nuova funzione o ne cambia la firma.',
  'reg-guard': 'Toglie un controllo: ciò che prima veniva fermato ora prosegue.', 'reg-err': 'Toglie la gestione di un errore: un fallimento ora può propagarsi.', 'reg-auth': 'Toglie un controllo di accesso: possibile accesso non autorizzato.',
  'reg-res': 'Non rilascia più una risorsa: possibili leak.', 'reg-await': 'Non attende più il risultato: ordine ed esito possono cambiare.', 'reg-test': 'Riduce le verifiche automatiche: meno protezione dalle regressioni.', 'reg-skip': 'Disabilita altri test.',
  'reg-del': 'Elimina codice che esisteva.', 'reg-op': 'Cambia la condizione: i casi limite si comportano in modo diverso.', 'reg-const': 'Cambia un valore o una soglia: cambia il comportamento ai limiti.', 'reg-lit': 'Cambia una stringa o una chiave: chi la usa altrove potrebbe non trovarla più.',
  'reg-fn-removed': 'Elimina una funzione: chi la chiamava smette di funzionare.', 'reg-filedel': 'Elimina un file intero.', 'reg-testdel': 'Elimina un test.',
};
const sum = (t, n = 80) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Spiegazione in italiano, senza AI: cosa c'era prima, cosa fa ora, quale effetto ha. */
export function describeChange(u) {
  const rem = u.lines.filter((l) => l.k === '-').map((l) => l.t).filter((t) => !isComment(t)); const add = u.lines.filter((l) => l.k === '+').map((l) => l.t).filter((t) => !isComment(t));
  const eff = u.tags.filter((t) => t.sev !== 'none' && EFFECT[t.id]).sort((a, b) => (SEVW[b.sev] || 0) - (SEVW[a.sev] || 0)).slice(0, 3).map((t) => EFFECT[t.id]);
  const name = u.fn ? `«${u.fn}»` : u.file;
  let head;
  if (u.kind === 'new-file') head = `File nuovo${u.defs?.length ? `: definisce ${u.defs.slice(0, 5).join(', ')}` : ''}.`;
  else if (u.kind === 'removed-file') head = 'File eliminato.';
  else if (u.kind === 'new') head = `Nuova funzione ${name}${add[0] ? `: ${sum(add[0], 70)}` : ''}.`;
  else if (u.kind === 'removed') head = `La funzione ${name} esisteva e viene eliminata (${rem.length} righe).`;
  else if (u.kind === 'module') head = 'Modifica a livello di modulo (codice eseguito all\'import o all\'avvio).';
  else head = `${name} esisteva già e viene modificata.${rem.length ? ` Prima: ${sum(rem[0])}${rem.length > 1 ? ` (+${rem.length - 1} righe)` : ''}.` : ' Prima: nessuna riga equivalente.'} ${add.length ? `Ora: ${sum(add[0])}${add.length > 1 ? ` (+${add.length - 1} righe)` : ''}.` : 'Ora: queste righe non ci sono più.'}`;
  return [head, ...eff].join(' ');
}


const finalRemovedMap = (diff) => { const m = new Map(); for (const [f, d] of diff) m.set(f, new Set(d.hunks.flatMap((h) => h.removed.map((a) => norm(a.t))).filter((x) => x.length > 2))); return m; };
const finalAddedMap = (diff) => { const m = new Map(); for (const [f, d] of diff) m.set(f, new Set(d.hunks.flatMap((h) => h.added.map((a) => norm(a.t))).filter((x) => x.length > 2))); return m; };
const defNames = (lines) => new Set(lines.map((l) => defAt(l)?.name).filter(Boolean));
const cap140 = (arr) => arr.map((l) => l.replace(/\s+$/, '').slice(0, 140));

/**
 * REVISIONE BASATA SOLO SUI COMMIT del branch: per ogni commit, ogni funzione/file toccato diventa UNA voce con
 * lo stato PRIMA (il commit genitore), lo stato DOPO (il commit), se il codice esisteva gia' (modifica = rischio
 * regressione) o e' nuovo (rischio errori), una spiegazione e i tag di logica/regressione. Nessun codice fuori dai commit.
 * Le decisioni (consapevole / da fixare) sono salvate per contenuto.
 */
export async function buildReview({ repo, mb, commits, perCommit, finalDiff, store, ignored, max = 500 }) {
  const finals = finalAddedMap(finalDiff), finalsRem = finalRemovedMap(finalDiff);
  let n = 0; const items = []; const rcache = new Map();
  const read = async (ref, f) => { const k = ref + '|' + f; if (!rcache.has(k)) rcache.set(k, (await G.readFileAt(repo, ref, f)).split('\n')); return rcache.get(k); };
  const push = (it) => items.push({ id: 'R' + ++n, ...it });
  const hash = (...p) => crypto.createHash('sha1').update(p.join('\u0001')).digest('hex').slice(0, 14);
  for (const c of commits) {
    const a = perCommit.get(c.hash); if (!a || c.merge) continue;
    const beforeRef = c.hash === G.WT ? 'HEAD' : `${c.hash}^`, afterRef = c.hash === G.WT ? G.WT : c.hash;
    const seen = new Set();
    for (const f of a.files) {
      if (ignored(f.path)) continue;
      const d = a.diff.get(f.path);
      if (!d || !d.hunks.length) { // file eliminato / rinominato / binario
        const tags = [];
        if (f.status === 'D') tags.push(R.isTestPath(f.path) ? T('reg-testdel', 'Test eliminato', 'high', 'Un test in meno: la funzionalità resta coperta altrove?') : T('reg-filedel', 'File eliminato', R.isSourcePath(f.path) ? 'medium' : 'low', 'Verifica che nessun import o configurazione lo referenzi ancora.'));
        else if (f.status === 'R') tags.push(T('trivial', 'File rinominato/spostato', 'none', ''));
        else if (R.isSensitiveFile(f.path)) tags.push(T('sec-file', 'File sensibile', 'critical', 'Non deve stare nel repository.'));
        else tags.push(T('trivial', 'File binario / senza modifiche di contenuto', 'none', ''));
        const key = hash('file', f.status, f.path); if (seen.has(key)) continue; seen.add(key);
        const u = { key, commit: c.short, file: f.path, oldPath: f.oldPath, fileStatus: f.status, kind: f.status === 'D' ? 'removed-file' : 'file', fn: '', newStart: 0, lines: [], extra: 0, before: [], after: [], tags, trivial: tags[0].id === 'trivial', superseded: false };
        u.explain = describeChange(u); push(u); continue;
      }
      const src = R.langOf(f.path) !== 'other';
      const after = src && f.status !== 'D' ? await read(afterRef, f.path) : [];
      const before = src && f.status !== 'A' ? await read(beforeRef, f.oldPath || f.path) : [];
      const afterDefs = defNames(after);
      // RIFERIMENTO = branch di baseline (mb), non il commit genitore: una regressione esiste solo se il codice toccato
      // esisteva nel riferimento. Togliere un `if` aggiunto da un commit precedente di questo branch non e' una regressione.
      const baseLines = src && f.status !== 'A' && mb ? await read(mb, f.oldPath || f.path) : [];
      const baseSet = new Set(baseLines.map((l) => norm(l)).filter((q) => q.length > 2)); const baseDefs = defNames(baseLines);
      const mk = (x) => {
        const lines = [...x.removed.map((r) => ({ k: '-', n: r.n, t: r.t.slice(0, 220), own: src && baseSet.size > 0 && !baseSet.has(norm(r.t)) })), ...x.added.map((r) => ({ k: '+', n: r.n, t: r.t.slice(0, 220) }))];
        const removedBase = baseSet.size || !src ? x.removed.filter((r) => baseSet.has(norm(r.t))) : x.removed; // solo le righe che esistevano nel riferimento
        const cl = classify(f.path, { added: x.added, removed: removedBase });
        const lo = Math.min(...x.ranges.map((r) => r[0])), hi = Math.max(...x.ranges.map((r) => r[1]));
        const rf = a.findings.filter((y) => y.file === f.path && y.line >= lo && y.line <= hi && y.severity !== 'info');
        const tags = [...rf.map((y) => ({ id: y.rule, label: y.message, sev: y.severity, hint: 'Segnalazione delle regole statiche: correggi nel codice.', detail: y.code || '', rule: true })), ...cl.tags];
        const addN = x.added.map((r) => norm(r.t)).filter((q) => q.length > 2), remN = x.removed.map((r) => norm(r.t)).filter((q) => q.length > 2);
        const set = finals.get(f.path), rset = finalsRem.get(f.path);
        const superseded = addN.length > 0 ? !(set && addN.some((q) => set.has(q))) : remN.length > 0 && !(rset && remN.some((q) => rset.has(q)));
        const u = { key: hash(f.path, x.kind, x.fn, remN.join('|'), '--', addN.join('|')), commit: c.short, file: f.path, oldPath: f.oldPath, fileStatus: f.status, kind: x.kind, fn: x.fn || '', defs: x.defs, newStart: x.ranges[0][0], oldStart: x.oldStart, lines: lines.slice(0, 60), extra: Math.max(0, lines.length - 60), before: cap140(x.before || []), after: cap140(x.after || []), tags, trivial: cl.trivial && !rf.length, superseded };
        u.explain = describeChange(u); return u;
      };
      if (f.status === 'A') { const added = d.hunks.flatMap((h) => h.added); const u = mk({ kind: 'new-file', removed: [], added, ranges: [[1, Math.max(1, added.length)]], after: after.slice(0, 40), defs: [...afterDefs].slice(0, 12) }); if (!seen.has(u.key)) { seen.add(u.key); push(u); } continue; }
      const groups = new Map(); const removedUnits = [];
      for (const h of d.hunks) {
        const remDefs = h.removed.map((r) => defAt(r.t)?.name).filter((nm) => nm && !afterDefs.has(nm));
        if (src && remDefs.length && !h.added.length) { const nm = remDefs.find((q) => baseDefs.has(q)); if (!nm) continue; /* funzione creata e poi tolta in questo branch: nulla da segnalare */ const di = baseLines.findIndex((l) => defAt(l)?.name === nm); removedUnits.push({ kind: 'removed', fn: nm, removed: h.removed, added: [], ranges: [[h.newStart, h.newStart + 1]], oldStart: h.oldStart, before: di >= 0 ? bodyRange(baseLines, di, 40) : [], after: [] }); continue; }
        let enc = { type: 'module' };
        if (src && after.length) { const idx = Math.min(Math.max(0, (h.added[0]?.n ?? h.newStart) - 1), after.length - 1); enc = enclosing(after, idx, f.path); }
        const key = enc.type === 'fn' ? 'fn:' + enc.name : enc.type === 'endpoint' ? 'ep:' + enc.label : 'module';
        let g = groups.get(key); if (!g) { g = { enc, hunks: [] }; groups.set(key, g); } g.hunks.push(h);
      }
      for (const g of groups.values()) {
        const added = g.hunks.flatMap((h) => h.added), removed = g.hunks.flatMap((h) => h.removed); const ranges = g.hunks.map((h) => [h.newStart, h.newStart + Math.max(1, h.added.length)]);
        let kind = 'module', fn = '', bef = [], aft = [];
        if (g.enc.type === 'fn') { fn = g.enc.name; kind = baseDefs.has(fn) ? 'modified' : 'new'; const bi = baseLines.findIndex((l) => defAt(l)?.name === fn); if (bi >= 0) bef = bodyRange(baseLines, bi, 40); aft = bodyRange(after, g.enc.line - 1, 40); }
        else if (g.enc.type === 'endpoint') { kind = 'modified'; fn = g.enc.handler || g.enc.label; aft = after.slice(Math.max(0, g.enc.line - 1), g.enc.line + 12); const bi = before.findIndex((l) => endpointInLine(l)?.label === g.enc.label); if (bi >= 0) bef = before.slice(bi, bi + 12); }
        else if (src) { aft = after.slice(Math.max(0, g.hunks[0].newStart - 3), g.hunks[0].newStart + 12); bef = before.slice(Math.max(0, g.hunks[0].oldStart - 3), g.hunks[0].oldStart + 12); }
        const u = mk({ kind, fn, removed, added, ranges, oldStart: g.hunks[0].oldStart, before: bef, after: aft });
        if (!seen.has(u.key)) { seen.add(u.key); push(u); }
      }
      for (const r of removedUnits) { const u = mk(r); if (!seen.has(u.key)) { seen.add(u.key); push(u); } }
    }
  }
  for (const it of items) {
    const sev = maxSev(it.tags);
    it.level = it.trivial ? 'trivial' : sev >= 4 || it.tags.some((t) => t.rule && sev >= 3) ? 'problem' : 'check';
    const s = store[it.key]; it.state = it.superseded ? 'superseded' : s && (s.state === 'aware' || s.state === 'fix') ? s.state : 'open'; if (s?.note) it.note = s.note;
  }
  let list = items, truncated = 0;
  if (items.length > max) { const keep = items.filter((i) => i.level !== 'trivial'); list = [...keep, ...items.filter((i) => i.level === 'trivial')].slice(0, max); truncated = items.length - list.length; list.sort((a, b) => +a.id.slice(1) - +b.id.slice(1)); }
  const active = new Set(list.filter((i) => i.state !== 'superseded').map((i) => i.key)); const resolved = [];
  for (const [k, v] of Object.entries(store)) if (v.state === 'fix' && !active.has(k)) { resolved.push({ key: k, file: v.file, label: v.label }); store[k] = { ...v, state: 'resolved', at: new Date().toISOString() }; }
  return { items: list, resolved, truncated };
}

export function reviewStats(items) {
  const a = items.filter((i) => i.state !== 'superseded');
  const by = (f) => a.filter(f).length;
  const decided = by((i) => i.state === 'aware' || i.state === 'fix');
  return {
    total: a.length, superseded: items.length - a.length, aware: by((i) => i.state === 'aware'), fix: by((i) => i.state === 'fix'), open: by((i) => i.state === 'open'),
    problems: by((i) => i.level === 'problem'), blocking: by((i) => i.level === 'problem' && i.state !== 'aware'), toDecide: a.length - decided, trivial: by((i) => i.level === 'trivial'),
  };
}

export function reviewChecklistItem(st) {
  const status = !st.total ? 'pass' : st.blocking ? 'fail' : st.toDecide ? 'warn' : 'pass';
  const detail = !st.total ? 'nessuna modifica da rivedere' : `${st.total - st.toDecide}/${st.total} decise · ${st.blocking} problemi bloccanti · ${st.fix} da fixare · ${st.superseded} riscritte nei commit successivi`;
  return { id: 'c14', title: 'Revisione di ogni modifica (riga per riga, commit per commit)', status, detail };
}

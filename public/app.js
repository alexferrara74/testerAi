const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (url, opt) => { const r = await fetch(url, opt); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; };
const post = (url, body, m = 'POST') => api(url, { method: m, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let tt; const toast = (m) => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), 2600); };

/* ---------- tema, navigazione ---------- */
const applyTheme = (t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
applyTheme(ls.get('theme', null));
$('theme').onclick = () => { const dark = (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark'; const t = dark ? 'light' : 'dark'; ls.set('theme', t); applyTheme(t); };
function view(v) {
  document.querySelectorAll('.nav[data-v]').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  for (const k of ['an', 'rep', 'cfg']) $('v-' + k).classList.toggle('hide', k !== v);
  if (v === 'rep' && !$('rep').innerHTML) loadList(); if (v === 'cfg') loadCfg();
}
document.querySelectorAll('.nav[data-v]').forEach((b) => b.onclick = () => { if (b.dataset.v === 'rep') { $('rep').innerHTML = ''; } view(b.dataset.v); });

let UNIT = 'tokens';
async function quota() {
  try { const u = await api('/api/usage'); UNIT = u.unit || 'tokens'; const cr = UNIT === 'credits';
    const used = cr ? u.credits.used : u.used, lim = cr ? u.credits.limit : u.limit, rem = cr ? u.credits.remaining : u.remaining, f = (x) => Math.round(x * 1000) / 1000;
    const p = Math.min(100, used / lim * 100);
    $('gMonth').textContent = u.month; $('gBar').style.width = p + '%'; $('gBar').style.background = p > 85 ? 'var(--crit)' : p > 60 ? 'var(--high)' : '';
    $('gTxt').textContent = cr ? `${f(used)} / ${lim} crediti · ${f(rem)} residui · ${u.used} token` : `${u.used} / ${u.limit} token usati · ${u.remaining} residui${u.aiu ? ` · Copilot: ${f(u.aiu)} unità AI` : ''}`;
    $('aiHint').textContent = cr ? `Residuo mese: ${f(rem)} crediti. Senza AI il costo è 0.` : `Residuo mese: ${u.remaining} token. Senza AI il costo è 0.`;
    if ($('quota')) $('quota').textContent = cr ? `${f(used)}/${lim} crediti` : `${u.used}/${u.limit}`; if ($('u_used')) { $('u_used').value = u.used; $('u_credits').value = f(u.credits.used); }
    applyUnit(); } catch {}
}
function applyUnit() { const cr = ($('b_unit') ? $('b_unit').value : UNIT) === 'credits'; document.querySelectorAll('.tk').forEach((e) => e.classList.toggle('hide', cr)); document.querySelectorAll('.cr').forEach((e) => e.classList.toggle('hide', !cr)); }
quota();
async function privacy() {
  try { const p = await api('/api/privacy'); const d = p.destinations;
    $('netTxt').innerHTML = p.offline ? 'Offline: nessuna connessione' : d.length ? d.map((x) => `${x.purpose.toUpperCase()} → ${esc(x.host)}`).join('<br>') : 'Nessuna uscita attiva';
    if ($('p_dir')) { $('p_dir').textContent = p.dataDir; $('p_env').textContent = [p.proxyEnv ? 'Proxy da ambiente: ' + p.proxyEnv : 'Nessun proxy nell\'ambiente', p.caEnv ? 'CA extra: ' + p.caEnv : ''].filter(Boolean).join(' · ');
      $('p_dest').innerHTML = '<b>Destinazioni consentite ora</b>' + (p.offline ? '<div class="hint">nessuna (offline)</div>' : d.map((x) => `<div class="hint">• <b>${esc(x.host)}</b> (${x.purpose}) — invia: ${esc(x.sends)}</div>`).join('') || '<div class="hint">nessuna</div>');
      $('p_log').innerHTML = p.log.map((e) => `<div>${esc(e.t.slice(11, 19))} ${esc(e.purpose)} ${esc(e.host)}${esc(e.path || '')} ${e.blocked ? '<span style="color:var(--crit)">BLOCCATA: ' + esc(e.blocked) + '</span>' : e.bytes + ' B → ' + e.status}</div>`).join('') || '<span class="hint">nessuna connessione registrata</span>'; } } catch {}
}
privacy();

/* ---------- picker cartella ---------- */
let cur = '';
async function browse(p) {
  try { const d = await api('/api/fs' + (p ? '?path=' + encodeURIComponent(p) : '')); cur = d.path; $('mpath').textContent = d.path + (d.isGit ? '  ✔ git' : '');
    $('mlist').innerHTML = (d.parent ? `<div class="dirx" data-p="${esc(d.parent)}">⬆ ..</div>` : '') + d.dirs.map((x) => `<div class="dirx" data-p="${esc(d.path.replace(/\/$/, '') + '/' + x)}">📁 ${esc(x)}</div>`).join('') || '<div class="empty">Nessuna sottocartella</div>';
    $('mlist').querySelectorAll('.dirx').forEach((e) => e.onclick = () => browse(e.dataset.p)); } catch (e) { toast(e.message); }
}
$('pick').onclick = () => { $('modal').classList.add('on'); browse($('path').value || ''); };
$('mclose').onclick = () => $('modal').classList.remove('on');
$('mok').onclick = () => { $('path').value = cur; $('modal').classList.remove('on'); loadBranches(); };
$('path').onchange = loadBranches;
const recents = () => { const r = ls.get('recent', []); $('recent').innerHTML = r.length ? '<span class="hint">Recenti:</span>' + r.map((p) => `<button class="chip" data-p="${esc(p)}">${esc(p.split('/').slice(-2).join('/'))}</button>`).join('') : ''; $('recent').querySelectorAll('.chip').forEach((c) => c.onclick = () => { $('path').value = c.dataset.p; loadBranches(); }); };
recents();

const flow = () => { $('fBase').textContent = $('base').value || 'base'; $('fBranch').textContent = $('branch').value || 'branch'; };
async function loadBranches() {
  try {
    const d = await api('/api/branches?path=' + encodeURIComponent($('path').value));
    const opts = d.branches.map((b) => `<option>${esc(b.name)}</option>`).join('');
    $('branch').innerHTML = opts; $('branch').value = d.current; $('base').innerHTML = opts;
    if (d.suggestedBase) { $('base').value = d.suggestedBase; $('baseHint').textContent = '✨ suggerita: la scegli tu'; }
    flow(); ls.set('recent', [$('path').value, ...ls.get('recent', []).filter((x) => x !== $('path').value)].slice(0, 4)); recents();
  } catch (e) { $('baseHint').textContent = e.message; }
}
$('branch').onchange = async () => { flow(); try { const d = await api(`/api/branches?path=${encodeURIComponent($('path').value)}&branch=${encodeURIComponent($('branch').value)}`); if (d.suggestedBase) { $('base').value = d.suggestedBase; $('baseHint').textContent = '✨ suggerita: la scegli tu'; flow(); } } catch {} };
$('base').onchange = () => { $('baseHint').textContent = ''; flow(); };
$('baseRef').oninput = () => { $('fBase').textContent = $('baseRef').value.trim() || $('base').value || 'baseline'; };

/* ---------- documenti (drag & drop) ---------- */
const drop = $('drop'); let docFiles = [];
const b64 = async (f) => { const u8 = new Uint8Array(await f.arrayBuffer()); let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(bin); };
const readDoc = async (f) => (/\.pdf$/i.test(f.name) ? { name: f.name, b64: await b64(f) } : { name: f.name, text: await f.text() });
async function previewDocs() {
  if (!docFiles.length) { $('docPrev').textContent = ''; return; }
  try { const r = await post('/api/docs/preview', { docs: await Promise.all(docFiles.map(readDoc)) });
    $('docPrev').innerHTML = `📑 <b>${r.rules}</b> regole estratte in locale${r.sample.length ? ` · es.: <span class="mono">${esc(r.sample[0])}</span>` : ''}${r.warnings.map((w) => `<div style="color:var(--high)">⚠ ${esc(w)}</div>`).join('')}${r.rules === 0 && !r.warnings.length ? '<div style="color:var(--high)">⚠ Nessuna regola riconosciuta: usa elenchi puntati o frasi con «deve / vietato / must». Le «Informazioni aggiuntive» arrivano comunque all\'AI.</div>' : ''}`; } catch (e) { $('docPrev').textContent = e.message; }
}
const showFiles = () => { $('fileList').innerHTML = docFiles.map((f, i) => `<span class="pill">📄 ${esc(f.name)} <a href="#" data-i="${i}" style="text-decoration:none;color:var(--mut)">✕</a></span>`).join(''); $('fileList').querySelectorAll('a').forEach((a) => a.onclick = (e) => { e.preventDefault(); docFiles.splice(+a.dataset.i, 1); showFiles(); previewDocs(); }); };
drop.onclick = () => $('docs').click();
$('docs').onchange = () => { docFiles.push(...$('docs').files); showFiles(); previewDocs(); };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); docFiles.push(...e.dataTransfer.files); showFiles(); previewDocs(); };

/* ---------- avvio analisi ---------- */
let PH = [['collect', 'Raccolta modifiche'], ['rules', 'Regole statiche'], ['cve', 'Verifica CVE'], ['commits', 'Analisi per commit'], ['review', 'Revisione riga per riga'], ['impact', 'Impatto sugli endpoint'], ['symbols', 'Simboli rimossi / firme'], ['ai', 'Revisione AI']], maxPh = 0, t0 = 0;
function drawProg(j, done) {
  if (j?.phases) PH = j.phases;
  const cur = done ? PH.length : Math.max(maxPh, PH.findIndex((p) => p[0] === j?.phase)); maxPh = Math.max(maxPh, cur < 0 ? 0 : cur); // mai indietro: l'elenco non sparisce
  const sec = Math.round((Date.now() - t0) / 1000);
  $('prog').innerHTML = `<div class="card">${PH.map(([k, n], i) => `<div class="${i < maxPh ? 'done' : i === maxPh ? 'now' : ''}">${i < maxPh ? '✔' : i === maxPh ? '<span class="spin"></span>' : '○'} ${esc(n)}${i === maxPh && j?.detail ? ` <span class="hint">· ${esc(j.detail)}</span>` : ''}</div>`).join('')}<div class="hint" style="margin-top:8px">⏱ ${sec}s${sec > 20 ? ' · repository grande: la risalita dei chiamanti può richiedere un po\'' : ''}</div></div>`;
}
$('run').onclick = async () => {
  if (!$('path').value || !$('branch').value) return toast('Scegli prima repository e branch');
  $('run').disabled = true; maxPh = 0; t0 = Date.now(); drawProg({ phase: 'collect' });
  try {
    const docs = await Promise.all(docFiles.map(readDoc));
    const { job } = await post('/api/analyze', { path: $('path').value, branch: $('branch').value, base: $('baseRef').value.trim() || $('base').value, docs, note: $('docsText').value, useAI: $('useAI').checked });
    for (;;) {
      await new Promise((r) => setTimeout(r, 450));
      const j = await api('/api/jobs/' + job); drawProg(j);
      if (j.status === 'error') throw new Error(j.error);
      if (j.status === 'done') { drawProg(null, true); quota(); await new Promise((r) => setTimeout(r, 350)); $('prog').innerHTML = ''; $('rep').innerHTML = ' '; view('rep'); showReport(j.reportId); break; }
    }
  } catch (e) { $('prog').innerHTML = ''; toast('❌ ' + e.message); } finally { $('run').disabled = false; }
};

/* ---------- lista report ---------- */
async function loadList() {
  const l = await api('/api/reports');
  $('repList').innerHTML = `<h2>Report</h2><p class="sub">Analisi salvate.</p>` + (l.length ? `<div class="grid g2">${l.map((r) => `<div class="card" style="cursor:pointer;margin:0" data-id="${r.id}"><div class="row"><b class="grow">${esc(r.branch)}</b>${score(r.summary).html}</div><div class="hint">← ${esc(r.base)} · ${new Date(r.createdAt).toLocaleString()}</div><div class="hint mono" style="margin-top:6px">${esc(r.repo)}</div><div class="row" style="margin-top:8px"><span class="pill">${r.summary.commits} commit</span><span class="pill">${r.summary.files} file</span><span class="pill">${r.summary.findings} segnalazioni</span></div></div>`).join('')}</div>` : '<div class="card empty">Nessun report: avvia la prima analisi.</div>');
  $('repList').querySelectorAll('[data-id]').forEach((c) => c.onclick = () => showReport(c.dataset.id));
}
const W = { critical: 25, high: 10, medium: 3, low: 1, info: 0 }, COL = { critical: 'var(--crit)', high: 'var(--high)', medium: 'var(--med)', low: 'var(--low)', info: 'var(--info)' };
function score(s) {
  const pen = Object.entries(s.bySeverity || {}).reduce((n, [k, v]) => n + (W[k] || 0) * v, 0), v = Math.max(0, 100 - pen);
  const c = v >= 80 ? 'var(--ok)' : v >= 50 ? 'var(--high)' : 'var(--crit)';
  return { v, c, html: `<span class="pill" style="color:${c}">salute ${v}</span>` };
}

/* ---------- report ---------- */
let R = null, tab = 'rv', rvF = 'todo', rvQ = '', rvOpen = {}, fLvl = 'all', tab0 = 1, selFile = null, fSev = 'all', fCat = 'all', fQ = '', fSt = 'all', fFQ = '';
const CATS = { syntax: '⌨ Sintassi', logic: '🧠 Logica', doc: '📑 Documento', security: '🔒 Sicurezza', error: '🐞 Errori', regression: '↩ Regressioni', quality: '🧹 Qualità' };
const LVL = { error: ['ERRORE', 'critical'], warning: ['WARNING', 'medium'], info: ['INFO', 'info'] };
const problemsOf = (r) => r.checklist.filter((c) => c.status === 'fail' || c.status === 'warn'); // la checklist mostra SOLO i problemi
const ICON = { pass: '✔', warn: '!', fail: '✕', manual: '👁' };
async function showReport(id) { R = await api('/api/reports/' + id); tab = 'rv'; selFile = null; rvF = 'todo'; rvQ = ''; rvOpen = {}; fSev = fCat = fSt = fLvl = 'all'; fQ = fFQ = ''; $('repList').innerHTML = ''; drawReport(); }
function drawReport() {
  const r = R, s = r.summary, sc = score(s), pr = problemsOf(r), done = pr.filter((c) => c.checked).length;
  const rs = r.review?.stats || { total: 0, toDecide: 0 }; const tabs = [['rv', 'Revisione', `${rs.total - rs.toDecide}/${rs.total}`], ['im', 'Impatto', (r.impact?.endpoints || []).length], ['ov', 'Panoramica'], ['fl', 'Modifiche', s.files], ['cm', 'Cronologia', s.commits], ['fd', 'Segnalazioni', s.findings], ['dp', 'Dipendenze', (r.deps || []).length], ['ck', 'Checklist', pr.length ? `${pr.length - done} da risolvere` : '✔']];
  $('rep').innerHTML = `
  <div class="row" style="margin-bottom:6px"><button class="btn" id="back">← Report</button><div class="grow"></div><button class="btn" id="copy">⧉ Copia link</button><a class="btn" href="/api/reports/${r.id}.md" download="report-${r.id}.md">⬇ Markdown</a></div>
  <h2><span class="pill ac" style="font-size:16px">${esc(r.base)}</span> ← ${esc(r.branch)}</h2>
  <p class="sub mono">${esc(r.repo)} · merge-base ${r.mergeBase.slice(0, 8)}${r.baseDetected ? ' · base dedotta' : ''}${r.behind ? ` · ⚠ indietro di ${r.behind} commit` : ''}${r.dirty ? ` · ⚠ ${r.dirty} file non committati` : ''}</p>
  <div class="tabs">${tabs.map(([k, n, c]) => `<button class="tab ${tab === k ? 'on' : ''}" data-t="${k}">${n}${c !== undefined ? `<em>${c}</em>` : ''}</button>`).join('')}</div>
  <div id="pane"></div>`;
  $('back').onclick = () => { $('rep').innerHTML = ''; loadList(); };
  $('copy').onclick = () => { navigator.clipboard?.writeText(location.origin + '/#' + r.id); toast('Link copiato'); };
  $('rep').querySelectorAll('.tab').forEach((t) => t.onclick = () => { tab = t.dataset.t; drawReport(); });
  ({ rv: pReview, im: pImpact, ov: pOv, fl: pFiles, cm: pCommits, fd: pFind, dp: pDeps, ck: pCheck })[tab]();
}
function pImpact() {
  const im = R.impact || { endpoints: [] }, eps = im.endpoints, RK = { critical: 'critical', high: 'high', medium: 'medium', low: 'low' };
  $('pane').innerHTML = `<p class="hint">Per ogni modifica fatta in un punto <b>già esistente</b> si risalgono i chiamanti fino agli endpoint (HTTP, eventi, job). Analisi statica, 0 token · ${im.analyzed || 0} modifiche analizzate${im.error ? ' · ⚠ ' + esc(im.error) : ''}${im.disabled ? ' · <b>disattivata</b> in configurazione' : ''}</p>
  ${eps.length ? eps.map((e) => `<div class="card"><div class="row"><span class="tag ${RK[e.risk]}">${e.risk}</span><b class="mono grow">${esc(e.label)}</b><span class="hint mono">${esc(e.file)}:${e.line}</span></div>
   ${e.chains.map((c) => `<div class="row mono" style="margin:6px 0">${c.map((n, k) => `<span class="pill ${k === 0 ? 'ac' : ''}">${esc(n)}</span>${k < c.length - 1 ? '<span class="hint">→</span>' : ''}`).join('')}<span class="hint">⇒</span><span class="pill" style="border-color:var(--ac)">${esc(e.label)}</span></div>`).join('')}
   <div class="hint">${e.items.length} modifiche coinvolte: ${e.items.map((id) => { const it = R.review.items.find((x) => x.id === id); return it ? `<span class="mono">${esc(it.file)}:${it.newStart || 1}</span> (${esc(it.commit)})` : id; }).join(', ')}</div></div>`).join('') : `<div class="card empty">${im.analyzed ? 'Nessuna delle modifiche in punti esistenti raggiunge un endpoint riconosciuto 👍<br><span class="hint">Riconosco route Express/Fastify/Koa, Flask/FastAPI, Spring, NestJS, Go, Next.js, eventi e job.</span>' : 'Nessuna modifica in punti esistenti da analizzare.'}</div>`}`;
}
function pOv() {
  const r = R, s = r.summary, sc = score(s), tot = Math.max(1, s.findings), pr = problemsOf(r), done = pr.filter((c) => c.checked).length;
  const catN = {}; r.findings.forEach((f) => catN[f.category] = (catN[f.category] || 0) + 1);
  const topC = [...r.commits].filter((c) => c.analysis).sort((a, b) => b.analysis.risk - a.analysis.risk).slice(0, 3).filter((c) => c.analysis.risk > 0);
  $('pane').innerHTML = `
  <div class="grid g2">
   <div class="card row" style="gap:22px"><div class="ring" style="--v:${sc.v};--c:${sc.c}"><div><div><b>${sc.v}</b><br><small>salute</small></div></div></div>
    <div class="grow"><h3 style="margin-bottom:4px">Esito</h3><div class="hint"><b style="color:var(--crit)">${s.byLevel?.error || 0} errori</b> · <b style="color:var(--med)">${s.byLevel?.warning || 0} warning</b> · ${s.byLevel?.info || 0} info — su ${s.files} file e ${s.commits} commit.</div>
     <div class="stack">${['critical', 'high', 'medium', 'low', 'info'].map((k) => `<i style="width:${(s.bySeverity[k] || 0) / tot * 100}%;background:${COL[k]}" title="${k}"></i>`).join('')}</div>
     <div class="row">${['critical', 'high', 'medium', 'low', 'info'].map((k) => s.bySeverity[k] ? `<span class="tag ${k}">${k} ${s.bySeverity[k]}</span>` : '').join('')}</div></div></div>
   <div class="card"><h3>Modifiche vs ${esc(r.base)}</h3><div class="grid g4">
    <div class="tile"><b>${s.files}</b><span>file</span></div><div class="tile"><b class="add">+${s.added}</b><span>righe</span></div><div class="tile"><b class="del">−${s.deleted}</b><span>righe</span></div><div class="tile"><b>${s.commits}</b><span>commit</span></div></div>
    <div class="row" style="margin-top:10px">${Object.entries(s.byStatus).map(([k, v]) => `<span class="pill"><span class="st ${k}">${k}</span> ${v}</span>`).join('')}</div></div>
  </div>
  <div class="grid g4">
   <div class="tile"><b style="color:${(s.buckets?.regressions || 0) ? 'var(--crit)' : 'var(--ok)'}">${s.buckets?.regressions || 0}</b><span>possibili regressioni su codice esistente</span></div>
   <div class="tile"><b style="color:${(s.buckets?.anomalies || 0) ? 'var(--high)' : 'var(--ok)'}">${s.buckets?.anomalies || 0}</b><span>anomalie nel codice (null pointer, eccezioni, operatori, sintassi)</span></div>
   <div class="tile"><b style="color:${(s.buckets?.doc || 0) ? 'var(--high)' : 'var(--ok)'}">${s.buckets?.doc || 0}</b><span>incoerenze con documento / prompt</span></div>
   <div class="tile"><b style="color:${(s.buckets?.security || 0) ? 'var(--high)' : 'var(--ok)'}">${s.buckets?.security || 0}</b><span>problemi di sicurezza</span></div>
  </div>
  <div class="grid g3">
   <div class="card"><h3>Per categoria</h3>${Object.entries(CATS).map(([k, n]) => `<div class="row" style="margin:6px 0"><span class="grow">${n}</span><b>${catN[k] || 0}</b></div>`).join('')}</div>
   <div class="card"><h3>Commit più rischiosi</h3>${topC.length ? topC.map((c) => `<div style="margin:6px 0"><span class="mono">${c.short}</span> ${esc(c.subject)} <span class="tag ${c.analysis.risk >= 8 ? 'critical' : c.analysis.risk >= 4 ? 'high' : 'medium'}">${c.analysis.risk}</span></div>`).join('') : '<div class="hint">Nessun commit a rischio 👍</div>'}</div>
   <div class="card"><h3>Token AI</h3>${r.ai.used ? `<b style="font-size:24px">${r.ai.spent}</b> <span class="hint">token${r.ai.unit === 'credits' || r.ai.credits ? ` · <b>${Math.round((r.ai.credits || 0) * 1000) / 1000}</b> crediti (mese ${Math.round(((r.ai.creditsUsedBefore || 0) + (r.ai.credits || 0)) * 1000) / 1000}/${r.ai.creditsLimit})` : ` · mese ${r.ai.monthlyUsedBefore + r.ai.spent}/${r.ai.monthlyLimit}`}${r.ai.aiu ? ` · ${r.ai.aiu} unità AI` : ''}</span><div class="hint">${r.ai.calls} chiamate (${r.ai.cached} da cache) · ${r.ai.skipped} elementi non inviati${r.ai.guided ? ` · analisi guidata: ${r.ai.guided.sent}/${r.ai.guided.changes} modifiche, ${r.ai.guided.rulesUsed.length}/${r.ai.guided.rulesTotal} regole usate${r.ai.guided.brief ? ', note incluse' : ''}` : ''}${r.ai.impactReviewed ? ` · ${r.ai.impactReviewed} impatti valutati a contesto chiuso` : ''}</div>${r.ai.errors.length ? `<div class="hint" style="color:var(--high)">⚠ ${esc(r.ai.errors.join('; '))}</div>` : ''}` : `<b style="font-size:24px">0</b> <div class="hint">${esc(r.ai.note || 'AI non usata')}</div>`}</div>
  </div>
  <div class="card"><h3>Checklist · ${pr.length ? `${pr.length - done} problemi da risolvere` : 'nessun problema'}</h3><div class="row">${pr.map((c) => `<span class="ico ${c.status}" title="${esc(c.title)}">${ICON[c.status]}</span>`).join('') || '<span class="hint">Tutti i controlli sono superati 🎉</span>'}</div></div>`;
}
function pFiles() {
  const r = R; const q = fFQ.toLowerCase();
  const list = r.files.filter((f) => (fSt === 'all' || f.status === fSt) && f.path.toLowerCase().includes(q));
  if (!selFile || !r.files.find((f) => f.path === selFile)) selFile = list[0]?.path;
  const byDir = {}; list.forEach((f) => { const d = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '.'; (byDir[d] ||= []).push(f); });
  const f = r.files.find((x) => x.path === selFile);
  $('pane').innerHTML = `<div class="row" style="margin-bottom:12px"><input class="grow" id="fq" placeholder="Cerca file…" value="${esc(fFQ)}">${['all', 'A', 'M', 'D', 'R'].map((k) => `<button class="chip ${fSt === k ? 'on' : ''}" data-s="${k}">${k === 'all' ? 'Tutti' : k}</button>`).join('')}</div>
  <div class="split"><div class="card tree" style="margin:0">${Object.entries(byDir).map(([d, fs]) => `<div class="dir">${esc(d)}</div>${fs.map((x) => `<div class="f ${x.path === selFile ? 'on' : ''}" data-p="${esc(x.path)}"><span class="st ${x.status}">${x.status}</span><span class="nm">${esc(x.path.split('/').pop())}</span><span class="add mono">+${x.add}</span><span class="del mono">−${x.del}</span></div>`).join('')}`).join('') || '<div class="empty">Nessun file</div>'}</div>
  <div class="card" style="margin:0">${f ? `<div class="row" style="margin-bottom:10px"><span class="st ${f.status}">${f.status}</span><b class="mono grow">${f.oldPath ? esc(f.oldPath) + ' → ' : ''}${esc(f.path)}</b><span class="add">+${f.add}</span><span class="del">−${f.del}</span></div>
   ${f.binary ? '<div class="empty">File binario</div>' : `<div class="diff mono">${f.changes.map((l) => `<div class="${l.k === '+' ? 'p' : 'm'}"><span class="ln">${l.n}</span><span class="sg">${l.k}</span>${esc(l.t)}</div>`).join('')}${f.truncated ? '<div><span class="ln"></span>… troncato</div>' : ''}</div>`}` : '<div class="empty">Seleziona un file</div>'}</div></div>`;
  $('fq').oninput = (e) => { fFQ = e.target.value; const p = e.target.selectionStart; pFiles(); $('fq').focus(); $('fq').setSelectionRange(p, p); };
  $('pane').querySelectorAll('[data-s]').forEach((c) => c.onclick = () => { fSt = c.dataset.s; pFiles(); });
  $('pane').querySelectorAll('.f').forEach((c) => c.onclick = () => { selFile = c.dataset.p; pFiles(); });
}
function pCommits() {
  const r = R;
  $('pane').innerHTML = `<p class="hint">Cronologia dei commit del branch (solo per riferimento: la revisione è sul risultato finale rispetto alla baseline) · analisi a 0 token${r.summary.commitsAnalyzed < r.summary.commits ? ` · analizzati ${r.summary.commitsAnalyzed}/${r.summary.commits}` : ''}</p><div class="tl">${[...r.commits].reverse().map((c) => { const a = c.analysis, rk = a ? (a.risk >= 8 ? 8 : a.risk >= 4 ? 4 : a.risk >= 2 ? 2 : 0) : 0;
    return `<details class="c r${rk}"><summary class="card" style="margin:0"><div class="row"><span class="mono">${c.short}</span><b class="grow">${esc(c.subject)}${c.merge ? ' <span class="pill">merge</span>' : ''}</b>${a && a.risk ? `<span class="tag ${rk >= 8 ? 'critical' : rk >= 4 ? 'high' : 'medium'}">rischio ${a.risk}</span>` : ''}${a?.noTests ? '<span class="pill">senza test</span>' : ''}</div><div class="hint">${esc(c.author)} · ${new Date(c.date).toLocaleDateString()} · ${c.files} file · <span class="add">+${c.add}</span> <span class="del">−${c.del}</span></div></summary>
    <div class="card" style="margin:6px 0 0">${a ? `${a.files.map((f) => `<div class="mono"><span class="st ${f.status}">${f.status}</span> ${esc(f.oldPath ? f.oldPath + ' → ' : '')}${esc(f.path)}</div>`).join('')}${a.findings.map((f) => `<div style="margin-top:8px"><span class="tag ${f.severity}">${f.severity}</span> <span class="mono">${esc(f.file)}${f.line ? ':' + f.line : ''}</span> ${esc(f.message)}${f.fixedLater ? ' <span class="pill" style="color:var(--ok)">✔ corretto dopo</span>' : ''}</div>`).join('')}` : '<span class="hint">Non analizzato (oltre il limite)</span>'}</div></details>`; }).join('')}</div>`;
}
function pFind() {
  const r = R, q = fQ.toLowerCase();
  const list = r.findings.filter((f) => (fLvl === 'all' || f.level === fLvl) && (fSev === 'all' || f.severity === fSev) && (fCat === 'all' || f.category === fCat) && (`${f.file} ${f.message} ${f.rule}`).toLowerCase().includes(q));
  $('pane').innerHTML = `<div class="row" style="margin-bottom:8px"><input class="grow" id="fq" placeholder="Cerca per file, regola, testo…" value="${esc(fQ)}"></div>
  <div class="row" style="margin-bottom:8px">${[['all', 'Tutti'], ['error', 'Errori'], ['warning', 'Warning'], ['info', 'Info']].map(([k, n]) => `<button class="chip ${fLvl === k ? 'on' : ''}" data-lvl="${k}">${n}${k !== 'all' ? ' ' + (r.summary.byLevel?.[k] || 0) : ''}</button>`).join('')}</div>
  <div class="row" style="margin-bottom:12px">${['all', 'critical', 'high', 'medium', 'low', 'info'].map((k) => `<button class="chip ${fSev === k ? 'on' : ''}" data-sev="${k}">${k === 'all' ? 'Tutte' : k}</button>`).join('')}<span class="hint">|</span>${['all', ...Object.keys(CATS)].map((k) => `<button class="chip ${fCat === k ? 'on' : ''}" data-cat="${k}">${k === 'all' ? 'Tutte le categorie' : CATS[k]}</button>`).join('')}</div>
  <div class="card">${list.map((f) => `<div class="item"><span class="tag ${(LVL[f.level] || LVL.info)[1]}" style="height:fit-content">${(LVL[f.level] || LVL.info)[0]}</span><div class="grow"><div>${esc(f.message)}</div><div class="hint mono">${esc(f.file)}${f.line ? ':' + f.line : ''} · ${esc(f.rule)}${f.commit ? ' · commit ' + esc(f.commit) : ''}</div>${f.code ? `<div class="code mono">${esc(f.code)}</div>` : ''}${f.ai ? `<div class="hint">🤖 AI: ${esc(f.ai)}${f.aiNote ? ' – ' + esc(f.aiNote) : ''}</div>` : ''}</div></div>`).join('') || '<div class="empty">Nessuna segnalazione con questi filtri 🎉</div>'}</div>`;
  $('fq').oninput = (e) => { fQ = e.target.value; const p = e.target.selectionStart; pFind(); $('fq').focus(); $('fq').setSelectionRange(p, p); };
  $('pane').querySelectorAll('[data-lvl]').forEach((c) => c.onclick = () => { fLvl = c.dataset.lvl; pFind(); });
  $('pane').querySelectorAll('[data-sev]').forEach((c) => c.onclick = () => { fSev = c.dataset.sev; pFind(); });
  $('pane').querySelectorAll('[data-cat]').forEach((c) => c.onclick = () => { fCat = c.dataset.cat; pFind(); });
}
function pDeps() {
  const d = R.deps || [];
  $('pane').innerHTML = `<div class="card">${d.length ? `<p class="hint">CVE da OSV.dev, solo dipendenze nuove o cambiate${R.cve?.error ? ' · <span style="color:var(--high)">⚠ ' + esc(R.cve.error) + '</span>' : ''}</p><table><tr><th>Pacchetto</th><th>Da</th><th>A</th><th>CVE</th></tr>${d.map((x) => `<tr><td class="mono">${esc(x.ecosystem)}:${esc(x.name)}</td><td>${esc(x.from || '—')}</td><td>${esc(x.to)}</td><td>${x.vulns === null ? '<span class="hint">non verificato</span>' : x.vulns.length ? x.vulns.map((v) => `<div><span class="tag ${v.severity}">${esc(v.cve || v.id)}</span> <span class="hint">${esc(v.summary)}${v.fixed ? ' · fix ' + esc(v.fixed) : ''}</span></div>`).join('') : '<span class="add">nessuna</span>'}</td></tr>`).join('')}</table>` : '<div class="empty">Nessuna dipendenza modificata.</div>'}</div>`;
}
function pCheck() {
  const r = R, pr = problemsOf(r), done = pr.filter((c) => c.checked).length, ok = r.checklist.length - pr.length;
  $('pane').innerHTML = pr.length ? `<div class="card"><div class="bar"><i style="width:${done / pr.length * 100}%"></i></div><div class="hint" style="margin-bottom:6px">${done}/${pr.length} problemi presi in carico da te · ${ok} controlli superati non mostrati</div>${pr.map((c) => `<label class="item" style="cursor:pointer;margin:0;color:var(--tx);font-size:14px;font-weight:400"><input type="checkbox" data-c="${c.id}" ${c.checked ? 'checked' : ''} style="margin-top:6px"><span class="ico ${c.status}">${ICON[c.status]}</span><div class="grow"><div>${esc(c.title)}</div><div class="hint">${esc(c.detail)}</div></div></label>`).join('')}</div>` : `<div class="card empty">Nessun problema: tutti i ${r.checklist.length} controlli sono superati 🎉</div>`;
  $('pane').querySelectorAll('input[data-c]').forEach((i) => i.onchange = async () => { await post(`/api/reports/${r.id}/check`, { item: i.dataset.c, checked: i.checked }); R.checklist.find((c) => c.id === i.dataset.c).checked = i.checked; pCheck(); });
}
if (location.hash.length > 3) { $('rep').innerHTML = ' '; view('rep'); showReport(location.hash.slice(1)).catch(() => {}); }

/* ---------- revisione: checklist riga per riga ---------- */
const LV = { problem: ['Problema', 'critical'], check: ['Da verificare', 'medium'], trivial: ['Banale', 'info'] };
async function decide(keys, state) {
  const sy = window.scrollY;
  const res = await post(`/api/reports/${R.id}/review`, { keys, state }, 'POST');
  const set = new Set(keys); R.review.items.forEach((i) => { if (set.has(i.key) && i.state !== 'superseded') i.state = state; });
  R.review.stats = res.stats; R.checklist = res.checklist; drawReport(); window.scrollTo(0, sy);
}
function pReview() {
  const r = R, st = r.review.stats, all = r.review.items, q = rvQ.toLowerCase();
  const active = all.filter((i) => i.state !== 'superseded');
  const match = (i) => (rvF === 'all' || (rvF === 'todo' && i.state === 'open') || (rvF === 'problem' && i.level === 'problem') || (rvF === 'fix' && i.state === 'fix') || (rvF === 'aware' && i.state === 'aware')) && (`${i.file} ${i.tags.map((t) => t.label).join(' ')}`).toLowerCase().includes(q);
  const pct = (n) => (st.total ? n / st.total * 100 : 0);
  const fixes = active.filter((i) => i.state === 'fix');
  const ready = st.total > 0 && !st.blocking && !st.toDecide;
  const SECT = [['existing', '♻ Codice esistente modificato — rischio di regressione rispetto al riferimento', (i) => ['modified', 'module'].includes(i.kind)], ['new', '🆕 Codice nuovo — coerenza con documento/prompt e anomalie', (i) => ['new', 'new-file'].includes(i.kind)], ['removed', '🗑 Codice eliminato', (i) => ['removed', 'removed-file'].includes(i.kind)], ['other', '📄 Altro', () => true]];
  const taken = new Set(); const sections = SECT.map(([k, title, f]) => { const its = active.filter((i) => !taken.has(i.key) && f(i)); its.forEach((i) => taken.add(i.key)); const byFile = {}; its.filter(match).forEach((i) => (byFile[i.file] ||= []).push(i)); return { k, title, tot: its, byFile }; }).filter((x) => Object.keys(x.byFile).length);
  const sup = [];
  $('pane').innerHTML = `
  ${r.review.resolved?.length ? `<div class="card" style="border-color:var(--ok)"><b style="color:var(--ok)">✔ ${r.review.resolved.length} fix verificati</b> <span class="hint">le modifiche marcate «da fixare» non risultano più nel branch:</span>${r.review.resolved.map((x) => `<div class="hint mono">${esc(x.file)} — ${esc(x.label)}</div>`).join('')}</div>` : ''}
  <div class="card"><div class="row"><div class="grow"><h3 style="margin-bottom:2px">${ready ? '✅ Tutto deciso, nessun problema bloccante' : `Decisioni: ${st.total - st.toDecide}/${st.total}`}</h3>
   <div class="hint">${st.blocking ? `<b style="color:var(--crit)">${st.blocking} problemi bloccanti</b> da fixare nel codice o da accettare · ` : ''}${st.fix} da fixare · ${st.aware} consapevoli · ${st.open} da decidere${st.superseded ? ` · ${st.superseded} già riscritte in commit successivi` : ''}</div></div>
   <button class="btn" id="rvTriv">✔ Banali → consapevole</button><button class="btn p" id="rvRe">↻ Ri-analizza dopo i fix</button></div>
   <div class="stack" style="height:10px"><i style="width:${pct(st.aware)}%;background:var(--ok)"></i><i style="width:${pct(st.fix)}%;background:var(--high)"></i></div>
   ${r.review.truncated ? `<div class="hint" style="color:var(--high)">⚠ ${r.review.truncated} voci banali non mostrate (limite)</div>` : ''}</div>
  <div class="card" style="padding:10px 14px">🤖 ${r.ai.used ? `<b>AI usata</b>: ${r.ai.guided ? `${r.ai.guided.sent}/${r.ai.guided.changes} modifiche valutate rispetto a ${r.ai.guided.brief ? 'prompt' : ''}${r.ai.guided.brief && r.ai.guided.rulesUsed.length ? ' e ' : ''}${r.ai.guided.rulesUsed.length ? 'documento' : ''}${!r.ai.guided.brief && !r.ai.guided.rulesUsed.length ? 'regole' : ''}` : 'triage'} · ${r.ai.spent} token${r.ai.aiu ? ' · ' + r.ai.aiu + ' unità AI' : ''}` : `<b>AI non usata</b>: ${esc(r.ai.note || (r.ai.errors && r.ai.errors[0]) || 'non abilitata')}`}${r.ai.errors?.length && r.ai.used ? ` <span style="color:var(--high)">· ⚠ ${esc(r.ai.errors.join('; '))}</span>` : ''} <span class="hint">· «Spiega con AI» su una voce è un'analisi in più, a richiesta</span></div>
  ${fixes.length ? `<details class="card"><summary><b>🔧 Da fixare (${fixes.length})</b> <span class="hint">clic per l'elenco · poi committa e «Ri-analizza»</span></summary><div style="margin-top:10px">${fixes.map((i) => `<div class="mono" style="margin:4px 0">☐ ${esc(i.file)}:${i.newStart} <span class="hint">(${i.commit})</span> — ${esc(i.tags.filter((t) => t.sev !== 'none').map((t) => t.label).join('; '))}</div>`).join('')}<button class="btn" id="rvCopy" style="margin-top:8px">⧉ Copia come TODO</button></div></details>` : ''}
  <div class="row" style="margin-bottom:12px"><input class="grow" id="rvq" placeholder="Cerca file o tipo di modifica…" value="${esc(rvQ)}">${[['todo', 'Da decidere'], ['problem', 'Problemi'], ['fix', 'Da fixare'], ['aware', 'Consapevole'], ['all', 'Tutte']].map(([k, n]) => `<button class="chip ${rvF === k ? 'on' : ''}" data-f="${k}">${n}</button>`).join('')}</div>
  ${sections.length ? sections.map(({ title, tot, byFile }) => `<div class="card"><div class="row"><b class="grow">${title}</b><span class="pill">${tot.filter((i) => i.state !== 'open').length}/${tot.length}</span></div>${Object.entries(byFile).map(([file, its]) => { const op = rvOpen[file] !== false; return `<div style="margin-top:10px"><div class="row" data-ct="${esc(file)}" style="cursor:pointer"><span>${op ? '▾' : '▸'}</span><span class="mono grow">${esc(file)}</span><span class="pill">${its.length}</span><button class="btn" data-all="${esc(file)}" style="padding:3px 10px">✔ Tutto ok</button></div>${op ? its.map((i) => item(i)).join('') : ''}</div>`; }).join('')}</div>`).join('') : `<div class="card empty">${all.length ? 'Nessuna modifica con questo filtro 🎉' : 'Nessuna modifica da rivedere'}</div>`}
  ${sup.length ? `<details class="card"><summary class="hint">${sup.length} modifiche riscritte o annullate in commit successivi (non richiedono decisione)</summary>${sup.map((i) => `<div class="mono hint" style="margin:4px 0">${i.commit} ${esc(i.file)}:${i.newStart} — ${esc(i.tags.filter((t) => t.sev !== 'none').map((t) => t.label).join('; ') || 'modifica banale')}</div>`).join('')}</details>` : ''}`;
  $('rvq').oninput = (e) => { rvQ = e.target.value; const p = e.target.selectionStart; pReview(); $('rvq').focus(); $('rvq').setSelectionRange(p, p); };
  $('pane').querySelectorAll('[data-f]').forEach((c) => c.onclick = () => { rvF = c.dataset.f; pReview(); });
  $('pane').querySelectorAll('[data-ct]').forEach((c) => c.onclick = (e) => { if (e.target.closest('button')) return; rvOpen[c.dataset.ct] = rvOpen[c.dataset.ct] === false; pReview(); });
  $('pane').querySelectorAll('[data-all]').forEach((b) => b.onclick = () => { const its = active.filter((i) => i.file === b.dataset.all && i.level !== 'problem' && i.state === 'open'); if (!its.length) return toast('Restano solo problemi: decidili uno per uno'); decide(its.map((i) => i.key), 'aware'); });
  $('pane').querySelectorAll('[data-act]').forEach((b) => b.onclick = () => decide([b.dataset.k], b.dataset.act));
  $('pane').querySelectorAll('[data-ex]').forEach((b) => b.onclick = () => explainAi(all.find((x) => x.key === b.dataset.ex)));
  $('rvTriv').onclick = () => { const its = active.filter((i) => i.level === 'trivial' && i.state === 'open'); its.length ? decide(its.map((i) => i.key), 'aware') : toast('Nessuna voce banale da decidere'); };
  if ($('rvCopy')) $('rvCopy').onclick = () => { navigator.clipboard?.writeText(fixes.map((i) => `- [ ] ${i.file}:${i.newStart} (${i.commit}) ${i.tags.filter((t) => t.sev !== 'none').map((t) => t.label).join('; ')}`).join('\n')); toast('TODO copiato'); };
  $('rvRe').onclick = async () => { $('rvRe').disabled = true; toast('Ri-analisi in corso…'); try { const { job } = await post('/api/analyze', { path: r.repo, branch: r.branch, base: r.base, useAI: false }); for (;;) { await new Promise((x) => setTimeout(x, 500)); const j = await api('/api/jobs/' + job); if (j.status === 'error') throw new Error(j.error); if (j.status === 'done') { await showReport(j.reportId); toast('Ri-analisi completata'); break; } } } catch (e) { toast('❌ ' + e.message); $('rvRe').disabled = false; } };
}
function impactBlock(i) {
  const m = i.impact; if (!m) return '';
  if (m.isNew || m.note) return `<div class="hint">🧭 ${esc(m.note || '')}</div>`;
  const cls = { critical: 'critical', high: 'high', medium: 'medium', low: 'low' }[m.risk];
  return `<div style="border:1px solid var(--bd);border-radius:10px;padding:8px 10px;background:var(--panel2)"><div class="row"><b>🧭 Impatto</b><span class="tag ${cls}">${m.risk}</span><span class="hint">${m.callers} punti di chiamata${m.fn ? ' di <span class="mono">' + esc(m.fn) + '</span>' : ''}</span></div>
   ${m.endpoints.length ? m.endpoints.slice(0, 4).map((e) => `<div class="mono" style="margin-top:4px">${e.chain.map(esc).join(' → ')} <b>⇒ ${esc(e.label)}</b></div>`).join('') : '<div class="hint">Nessun endpoint raggiunto (chiamanti interni o non risolvibili staticamente).</div>'}
   ${m.reasons.map((x) => `<div class="hint">• ${esc(x)}</div>`).join('')}
   ${m.ai && !i.ai ? `<div style="margin-top:6px">🤖 <span class="tag ${m.ai.v === 'risk' ? 'high' : m.ai.v === 'ok' ? 'low' : 'medium'}">${m.ai.v === 'risk' ? 'rischio confermato' : m.ai.v === 'ok' ? 'nessun rischio' : 'incerto'}</span> <span class="hint">${esc(m.ai.why)}</span></div>` : ''}
   ${m.untouched.length ? `<div class="hint">Chiamanti non toccati dal branch: <span class="mono">${m.untouched.slice(0, 4).map(esc).join(', ')}</span></div>` : ''}${m.tests.length ? `<div class="hint">Test: <span class="mono">${m.tests.slice(0, 3).map(esc).join(', ')}</span></div>` : ''}</div>`;
}
const KIND = { modified: ['♻ Esistente — modificato', 'medium'], new: ['🆕 Nuovo', 'low'], 'new-file': ['🆕 File nuovo', 'low'], removed: ['🗑 Eliminato', 'high'], 'removed-file': ['🗑 File eliminato', 'high'], module: ['♻ Livello modulo', 'medium'], file: ['📄 File', 'info'] };
async function explainAi(i) {
  $('pane').querySelector(`[data-ex="${i.key}"]`).disabled = true; toast('Spiegazione in corso…');
  try { const r = await post(`/api/reports/${R.id}/explain`, { key: i.key }); i.aiExplain = r; quota(); drawReport(); } catch (e) { toast('❌ ' + e.message); drawReport(); }
}
function item(i) {
  const [lvl, cls] = LV[i.level], real = i.tags.filter((t) => t.sev !== 'none'), open = i.level !== 'trivial';
  const [kl, kc] = KIND[i.kind] || KIND.modified;
  const stCls = i.state === 'aware' ? 'var(--ok)' : i.state === 'fix' ? 'var(--high)' : 'var(--bd)';
  const ex = i.aiExplain;
  return `<div class="item" style="border-left:3px solid ${stCls};padding-left:12px;margin:8px 0;flex-direction:column;gap:6px;background:${i.state === 'open' ? 'transparent' : 'var(--panel2)'}">
   <div class="row"><span class="tag ${cls}">${lvl}</span><span class="pill">${kl}</span><span class="mono grow">${esc(i.oldPath ? i.oldPath + ' → ' : '')}${esc(i.file)}${i.fn ? ' · <b>' + esc(i.fn) + '</b>' : ''}${i.newStart ? ':' + i.newStart : ''}${i.commits?.length ? ` <span class="hint">(commit ${i.commits.map(esc).join(', ')})</span>` : ''}</span>
    ${i.state === 'aware' ? '<span class="pill" style="color:var(--ok)">✔ confermata</span>' : i.state === 'fix' ? '<span class="pill" style="color:var(--high)">🔧 da fixare</span>' : ''}</div>
   <div>${esc(i.explain || '')}</div>
   ${ex ? `<div style="border:1px solid var(--bd);border-radius:10px;padding:8px 10px;background:var(--panel2)">🤖 <b>Cosa fa:</b> ${esc(ex.does)}<div><b>Rispetto a prima:</b> ${esc(ex.delta)}</div>${ex.risk ? `<div style="color:var(--high)"><b>Rischio:</b> ${esc(ex.risk)}</div>` : ''}<div class="hint">${ex.spent || ''} token</div></div>` : ''}
   ${i.ai ? `<div>🤖 <span class="tag ${i.ai.v === 'viol' ? 'critical' : i.ai.v === 'risk' ? 'high' : i.ai.v === 'unsure' ? 'medium' : 'low'}">${{ viol: 'viola il documento', risk: 'rischio', unsure: 'incerto', ok: 'nessun problema' }[i.ai.v] || i.ai.v}</span> <span class="hint">${esc(i.ai.why || '')}${i.ai.rules?.length ? ' · ' + i.ai.rules.join(', ') : ''}</span></div>` : ''}
   ${impactBlock(i)}
   ${real.length ? `<div class="row">${real.map((t) => `<span class="tag ${t.sev}" title="${esc(t.hint)}">${esc(t.label)}</span>`).join('')}</div>${real.filter((t) => t.hint).slice(0, 3).map((t) => `<div class="hint">↳ ${esc(t.hint)}${t.detail ? ` <span class="mono">${esc(t.detail)}</span>` : ''}</div>`).join('')}` : ''}
   ${(i.before?.length || i.after?.length) ? `<details ${open ? 'open' : ''}><summary class="hint">Com'era prima → com'è ora</summary><div class="grid g2" style="margin-top:4px"><div><div class="hint">PRIMA (nel branch di riferimento)</div><pre class="diff mono" style="max-height:220px;margin:2px 0;padding:6px;white-space:pre-wrap">${i.before?.length ? esc(i.before.join('\n')) : '<span class="hint">— non esisteva —</span>'}</pre></div><div><div class="hint">DOPO (risultato finale)</div><pre class="diff mono" style="max-height:220px;margin:2px 0;padding:6px;white-space:pre-wrap">${i.after?.length ? esc(i.after.join('\n')) : '<span class="hint">— eliminato —</span>'}</pre></div></div></details>` : ''}
   ${i.lines.length ? `<details><summary class="hint">Righe modificate (${i.lines.length}${i.extra ? '+' + i.extra : ''})</summary><div class="diff mono" style="max-height:240px;margin-top:4px">${i.lines.map((l) => `<div class="${l.k === '+' ? 'p' : 'm'}"${l.own ? ' style="opacity:.55" title="Codice aggiunto da un commit precedente di questo branch: non esisteva nel riferimento, toglierlo non è una regressione"' : ''}><span class="ln">${l.n}</span><span class="sg">${l.k}</span>${esc(l.t)}${l.own ? ' <span class="hint">(codice di questo branch)</span>' : ''}</div>`).join('')}</div></details>` : ''}
   <div class="row"><button class="btn" data-act="aware" data-k="${i.key}" style="padding:5px 12px">✔ Confermo</button><button class="btn" data-act="fix" data-k="${i.key}" style="padding:5px 12px">✕ Rigetto / da fixare</button>${i.state !== 'open' ? `<button class="btn" data-act="open" data-k="${i.key}" style="padding:5px 12px">↺ Annulla</button>` : ''}${!ex && i.level !== 'trivial' ? `<button class="btn" data-ex="${i.key}" style="padding:5px 12px">🤖 Spiega con AI</button>` : ''}</div></div>`;
}

/* ---------- config ---------- */
const PRESETS = {
  copilot: { v: { provider: 'copilot', baseUrl: '', model: '', authHeader: 'Authorization', authScheme: 'Bearer', apiVersion: '' }, h: 'Copilot non usa API key: tramite l\'SDK ufficiale Microsoft/GitHub inserisci qui sotto un token GitHub (OAuth gho_/ghu_ oppure PAT fine-grained github_pat_; i ghp_ classici non sono supportati) di un account con licenza Copilot. Nessun login o variabile d\'ambiente del PC viene letto. Poi premi «Carica modelli». L\'agente gira SENZA strumenti: non può leggere file né eseguire comandi.' },
  ghmodels: { v: { provider: 'openai', baseUrl: 'https://models.github.ai/inference', model: 'openai/gpt-4.1-mini', authHeader: 'Authorization', authScheme: 'Bearer', apiVersion: '' }, h: 'API ufficiale GitHub Models: API key = Personal Access Token con permesso models:read.' },
  azure: { v: { provider: 'openai', baseUrl: 'https://<risorsa>.openai.azure.com/openai/deployments/<deployment>', model: '<deployment>', authHeader: 'api-key', authScheme: '', apiVersion: '2024-10-21' }, h: 'Sostituisci <risorsa> e <deployment>.' },
  openai: { v: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', authHeader: 'Authorization', authScheme: 'Bearer', apiVersion: '' }, h: '' },
  anthropic: { v: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-haiku-4-5', authHeader: 'Authorization', authScheme: 'Bearer', apiVersion: '' }, h: 'API key Anthropic nel campo API key.' },
  ollama: { v: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5-coder', authHeader: 'Authorization', authScheme: 'Bearer', apiVersion: '' }, h: 'Modello locale: nessun dato lascia il PC.' },
};
async function providerUi() {
  const cop = $('c_provider').value === 'copilot';
  document.querySelectorAll('.nc').forEach((e) => e.classList.toggle('hide', cop));
  $('l_key').textContent = cop ? 'Token GitHub (gho_… / ghu_… / github_pat_…)' : 'API key';
  $('c_sdk').textContent = '';
  if (cop) { try { const st = await api('/api/copilot/status'); $('c_sdk').innerHTML = st.installed ? `✔ SDK Copilot installato (v${esc(st.version)}). Accesso: solo il token qui sopra.` : `<div style="color:var(--high)">⚠ ${esc(st.error)}</div><div>${esc(st.hint || '')}</div><div class="mono">Node ${esc(st.node)} · progetto: ${esc(st.root)}</div><details><summary class="hint">Percorsi controllati (${(st.attempts || []).length})</summary>${(st.attempts || []).map((a) => `<div class="mono hint">${a.found ? '✔' : '✕'} ${esc(a.where)}${a.version ? ' · v' + esc(a.version) : ''}${a.error ? ' · ' + esc(a.error) : ''}</div>`).join('')}</details>`; } catch {} }
}
$('c_provider').onchange = providerUi;
$('c_preset').onchange = () => { const p = PRESETS[$('c_preset').value]; if (!p) return; for (const [k, v] of Object.entries(p.v)) $('c_' + k).value = v; manualModel('Inserisci le credenziali e premi «Carica modelli»'); providerUi(); if ($('c_preset').value === 'copilot') { $('b_unit').value = 'credits'; $('b_maxCalls').value = 6; $('b_maxContextTokens').value = 1500; $('b_docTokens').value = 300; applyUnit(); toast('Copilot: quota impostata in crediti — ricordati di salvare'); } $('c_presetHint').textContent = p.h; $('c_enabled').checked = true; };
/* ----- elenco modelli dal provider: si sceglie, non si digita ----- */
const modelValue = () => ($('c_modelSel').classList.contains('hide') ? $('c_model').value : $('c_modelSel').value);
function showModels(list, current) {
  const sel = $('c_modelSel'); const ids = list.map((m) => m.id);
  sel.innerHTML = (current && !ids.includes(current) ? `<option value="${esc(current)}">${esc(current)} (corrente)</option>` : '') + list.map((m) => `<option value="${esc(m.id)}">${esc(m.name && m.name !== m.id ? m.name + ' — ' + m.id : m.id)}</option>`).join('');
  sel.value = current || ids[0] || '';
  sel.classList.remove('hide'); $('c_model').classList.add('hide'); $('c_modelHint').textContent = `${list.length} modelli disponibili`;
}
function manualModel(msg) { $('c_modelSel').classList.add('hide'); $('c_model').classList.remove('hide'); $('c_modelHint').textContent = msg || ''; }
async function saveAi() { const ai = { enabled: true, extraHeaders: $('c_extraHeaders').value || '{}' }; AIF.forEach((k) => ai[k] = $('c_' + k).value); ai.model = modelValue(); ai.timeoutMs = +ai.timeoutMs || 60000; await post('/api/config', { ai }, 'PUT'); $('c_enabled').checked = true; privacy(); }
async function loadModels(silent) {
  $('c_modelHint').textContent = 'caricamento…';
  try {
    if (!silent) { const ai = { enabled: true, extraHeaders: $('c_extraHeaders').value || '{}' }; AIF.forEach((k) => ai[k] = $('c_' + k).value); ai.model = modelValue(); ai.timeoutMs = +ai.timeoutMs || 60000; await post('/api/config', { ai }, 'PUT'); $('c_enabled').checked = true; privacy(); }
    const r = await post('/api/models', {});
    if (!r.ok) { manualModel(`${r.error}${r.hint ? ' — ' + r.hint : ''}`); if (!silent) toast('❌ ' + r.error); return; }
    if (!r.models.length) return manualModel('Nessun modello restituito: indicalo a mano.');
    showModels(r.models, modelValue()); if (!silent) toast(`✔ ${r.models.length} modelli trovati`);
  } catch (e) { manualModel(e.message); if (!silent) toast('❌ ' + e.message); }
}
$('c_load').onclick = () => loadModels(false);
/* ----- minimi: l'AI non parte sotto questi valori, quindi il pannello non li accetta ----- */
let LIM = null;
function applyLimits(l) {
  if (!l) return; LIM = l;
  const set = (id, min, max, label) => { const el = $(id); if (!el) return; el.min = min; if (max) el.max = max; const lab = el.previousElementSibling; if (lab) lab.dataset.base = lab.dataset.base || lab.textContent.replace(/ \(min.*\)$/, ''); if (lab) lab.textContent = `${lab.dataset.base} (min ${min}${max ? ', max ' + max : ''})`; };
  set('b_monthlyTokens', l.minAnalysis); set('b_perAnalysisTokens', l.minAnalysis); set('b_maxContextTokens', l.minAnalysis); set('b_explainTokens', l.minExplain); set('b_maxOutputTokens', l.minOutput, l.maxOutput);
}
const clampField = (id, key) => { const el = $(id); if (!el || !LIM || el.value === '') return; const v = +el.value, lo = +el.min, hi = el.max ? +el.max : Infinity; const c = Math.min(hi, Math.max(lo, v)); if (c !== v) { el.value = c; toast(`Valore portato al ${v < lo ? 'minimo' : 'massimo'} consentito: ${c}`); } };
['b_monthlyTokens', 'b_perAnalysisTokens', 'b_maxContextTokens', 'b_explainTokens', 'b_maxOutputTokens'].forEach((id) => { const el = $(id); if (el) el.addEventListener('change', () => clampField(id)); });
const AIF = ['provider', 'baseUrl', 'model', 'apiKey', 'authHeader', 'authScheme', 'apiVersion', 'timeoutMs'], BF = ['strategy', 'unit', 'monthlyCredits', 'perAnalysisCredits', 'creditsPerUnit', 'monthlyTokens', 'perAnalysisTokens', 'maxContextTokens', 'explainTokens', 'maxOutputTokens', 'maxCalls', 'maxRounds', 'docTokens'];
async function loadCfg() {
  quota(); privacy(); const c = await api('/api/config'); manualModel('');
  $('p_offline').checked = c.privacy.offline; $('p_sendDocs').checked = c.privacy.sendDocs; $('p_sendCode').checked = c.privacy.sendCode; $('p_redact').checked = c.privacy.redactSecrets; $('p_http').checked = c.privacy.allowHttp; $('p_proxy').value = c.privacy.proxyUrl || ''; $('p_ca').value = c.privacy.caFile || '';
  AIF.forEach((k) => $('c_' + k).value = c.ai[k] ?? ''); $('c_extraHeaders').value = JSON.stringify(c.ai.extraHeaders || {}); $('c_enabled').checked = c.ai.enabled;
  BF.forEach((k) => $('b_' + k).value = c.budget[k]); $('b_cache').checked = c.budget.cache; applyLimits(c.limits); applyUnit();
  providerUi(); if (c.ai.enabled && (c.ai.apiKey || c.ai.provider === 'ollama')) loadModels(true);
  $('a_maxCommits').value = c.analysis.maxCommits; $('a_wt').checked = c.analysis.includeWorktree; $('a_impOn').checked = c.analysis.impact.enabled; $('a_impCallees').checked = c.analysis.impact.callees; $('a_impDepth').value = c.analysis.impact.maxDepth; $('a_maxReview').value = c.analysis.maxReviewItems; $('a_cveOn').checked = c.analysis.cve.enabled; $('a_osvUrl').value = c.analysis.cve.osvUrl; $('a_cacheHours').value = c.analysis.cve.cacheHours;
}
$('save').onclick = async () => {
  try {
    const ai = { enabled: $('c_enabled').checked, extraHeaders: $('c_extraHeaders').value || '{}' }; AIF.forEach((k) => ai[k] = $('c_' + k).value); ai.model = modelValue(); ai.timeoutMs = +ai.timeoutMs || 60000;
    const budget = { cache: $('b_cache').checked }; BF.forEach((k) => budget[k] = k === 'strategy' || k === 'unit' ? $('b_' + k).value : +$('b_' + k).value);
    const saved = await post('/api/config', { ai, budget, privacy: { offline: $('p_offline').checked, sendDocs: $('p_sendDocs').checked, sendCode: $('p_sendCode').checked, redactSecrets: $('p_redact').checked, allowHttp: $('p_http').checked, proxyUrl: $('p_proxy').value, caFile: $('p_ca').value }, analysis: { includeWorktree: $('a_wt').checked, impact: { enabled: $('a_impOn').checked, callees: $('a_impCallees').checked, maxDepth: +$('a_impDepth').value }, maxCommits: +$('a_maxCommits').value, maxReviewItems: +$('a_maxReview').value, cve: { enabled: $('a_cveOn').checked, osvUrl: $('a_osvUrl').value, cacheHours: +$('a_cacheHours').value } } }, 'PUT');
    $('cmsg').textContent = saved.adjusted?.length ? 'Valori corretti: ' + saved.adjusted.join(' · ') : ''; toast(saved.adjusted?.length ? '⚠ Alcuni valori sono stati portati nei limiti consentiti' : '✔ Configurazione salvata'); loadCfg(); privacy();
  } catch (e) { toast('❌ ' + e.message); }
};
$('test').onclick = async () => {
  $('cmsg').textContent = 'test in corso…'; $('diag').innerHTML = '';
  try {
    await saveAi(); // il test usa i valori che vedi nel form
    const r = await post('/api/config/test', {}); $('cmsg').textContent = '';
    $('diag').innerHTML = `<div class="card" style="border-color:${r.ok ? 'var(--ok)' : 'var(--crit)'}"><b>${r.ok ? '✔ Collegamento funzionante' : '✕ Collegamento non riuscito'}</b>${r.steps.map((x, i) => `<div style="margin-top:8px"><span class="ico ${x.ok ? 'pass' : 'fail'}" style="display:inline-grid;vertical-align:middle">${x.ok ? '✔' : '✕'}</span> <b>${i + 1}. ${esc(x.name)}</b><div class="hint" style="margin-left:34px">${esc(x.detail)}</div>${x.hint ? `<div style="margin-left:34px;color:var(--high)">💡 ${esc(x.hint)}</div>` : ''}</div>`).join('')}</div>`;
    if (r.ok) toast('✔ Connessione ok'); quota(); privacy();
  } catch (e) { $('cmsg').textContent = ''; toast('❌ ' + e.message); }
};
$('b_unit').onchange = applyUnit;
$('u_set').onclick = async () => { await post('/api/usage', { used: +$('u_used').value, credits: +$('u_credits').value }, 'PUT'); quota(); toast('Consumo aggiornato'); };
$('u_reset').onclick = async () => { await post('/api/usage', { used: 0, credits: 0 }, 'PUT'); quota(); toast('Consumo azzerato'); };

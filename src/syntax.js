import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as G from './git.js';
import { DATA } from './config.js';

const pexec = promisify(execFile);

/* ====================================================================================
 * Controllo di SINTASSI sul codice dei commit (0 token). Solo parsing, mai esecuzione:
 *   JS/MJS/CJS -> `node --check` · JSON -> JSON.parse · Python -> ast.parse · shell -> `bash -n`
 * Si controlla lo stato del file nell'ULTIMO commit che lo tocca e si segnala solo se il genitore era valido
 * (errore introdotto dal commit, non preesistente). Strumenti mancanti: il controllo viene saltato.
 * ==================================================================================== */
const kind = (f) => { const e = (f.split('.').pop() || '').toLowerCase(); return ({ js: 'js', mjs: 'js', cjs: 'js', json: 'json', py: 'py', sh: 'sh', bash: 'sh' })[e] || null; };

async function check(k, text, tmpDir) {
  if (k === 'json') {
    try { JSON.parse(text); return null; } catch (e) { const m = String(e.message).match(/position (\d+)/); return { line: m ? text.slice(0, +m[1]).split('\n').length : 1, message: String(e.message).slice(0, 160) }; }
  }
  const file = path.join(tmpDir, crypto.randomBytes(6).toString('hex') + (k === 'js' ? (/^\s*(import|export)\b/m.test(text) ? '.mjs' : '.cjs') : k === 'py' ? '.py' : '.sh'));
  fs.writeFileSync(file, text, { mode: 0o600 });
  try {
    if (k === 'js') await pexec(process.execPath, ['--check', file], { timeout: 6000, cwd: tmpDir });
    else if (k === 'py') await pexec('python3', ['-I', '-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', file], { timeout: 6000, cwd: tmpDir });
    else await pexec('bash', ['-n', file], { timeout: 6000, cwd: tmpDir });
    return null;
  } catch (e) {
    if (e.code === 'ENOENT') return 'skip'; // strumento non disponibile
    const err = String(e.stderr || e.message);
    const ln = err.match(new RegExp(`${path.basename(file).replace('.', '\\.')}:(\\d+)`)) || err.match(/line (\d+)/i);
    const lines = err.split('\n').map((x) => x.trim());
    const msg = lines.find((x) => /^(?:\w*Error|SyntaxError)\b/.test(x)) || lines.find((x) => /unexpected|invalid|syntax/i.test(x) && !/^at /.test(x)) || lines.find((x) => x && !/^at /.test(x)) || 'errore di sintassi';
    return { line: ln ? +ln[1] : 1, message: msg.replace(file, path.basename(file)).slice(0, 180) };
  } finally { try { fs.unlinkSync(file); } catch { /* ignora */ } }
}

export async function checkSyntax({ repo, commits, perCommit, ignored, max = 40 }) {
  const last = new Map(); // file -> ultimo commit che lo tocca
  for (const c of commits) { const a = perCommit.get(c.hash); if (!a || c.merge) continue; for (const f of a.files) if (f.status !== 'D' && kind(f.path) && !ignored(f.path)) last.set(f.path, c); }
  const tmp = path.join(DATA, 'tmp'); fs.mkdirSync(tmp, { recursive: true, mode: 0o700 });
  const out = []; let n = 0;
  for (const [file, c] of last) {
    if (n++ >= max) break;
    const k = kind(file); const after = await G.readFileAt(repo, c.hash === G.WT ? G.WT : c.hash, file);
    if (!after || after.length > 500000) continue;
    const r = await check(k, after, tmp); if (!r || r === 'skip') continue;
    const before = await G.readFileAt(repo, c.hash === G.WT ? 'HEAD' : `${c.hash}^`, file);
    if (before) { const b = await check(k, before, tmp); if (b && b !== 'skip') continue; } // gia' rotto prima: non introdotto da questo commit
    out.push({ rule: 'SYNTAX-ERROR', category: 'syntax', severity: 'critical', level: 'error', file, line: r.line, commit: c.short, message: `Errore di sintassi: ${r.message}`, code: '' });
  }
  return out;
}

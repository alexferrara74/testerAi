import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.js';

// Contatore mensile persistente dei token consumati: e' il vero limite aziendale (es. 2000/mese).
const FILE = () => path.join(DATA, 'usage.json');
const monthKey = () => new Date().toISOString().slice(0, 7);

export function readUsage() {
  let u = {};
  try { u = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { /* nuovo */ }
  if (u.month !== monthKey()) u = { month: monthKey(), used: 0, calls: 0, credits: 0, aiu: 0, log: [] };
  return u;
}
export function remaining(monthly) { return Math.max(0, monthly - readUsage().used); }
export function record(tokens, note, aiu = 0, credits = 0) {
  const u = readUsage();
  u.used += tokens; u.calls++; u.aiu = Math.round(((u.aiu || 0) + aiu) * 1e6) / 1e6; u.credits = Math.round(((u.credits || 0) + credits) * 1e6) / 1e6; // unita' AI e crediti Copilot (se riportati dall'SDK)
  u.log = [...(u.log || []), { t: new Date().toISOString(), tokens, aiu, credits, note }].slice(-50);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(u));
  return u;
}

// Correzione manuale (es. allineare al consumo reale dal portale del provider, o azzerare).
export function setUsed(tokens, credits) {
  const u = readUsage();
  if (tokens !== undefined) u.used = Math.max(0, Math.round(Number(tokens) || 0));
  if (credits !== undefined) u.credits = Math.max(0, Math.round((Number(credits) || 0) * 1e4) / 1e4); // allinea al contatore di GitHub
  u.log = [...(u.log || []), { t: new Date().toISOString(), tokens: 0, note: `impostato manualmente (token ${u.used}, crediti ${u.credits || 0})` }].slice(-50);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(u));
  return u;
}

// Rust pilot parity + benchmark harness. Writes docs/RUST_PILOT.md after a successful run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeFilters, matchCatalog } from '../src/filters.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'rust', 'nfa-core-rs', 'target', 'release', process.platform === 'win32' ? 'nfa-core-rs.exe' : 'nfa-core-rs');
if (!fs.existsSync(bin)) throw new Error('Build the Rust binary first: cd rust/nfa-core-rs && cargo build --release');
const work = path.join(root, '.rust-pilot');
fs.mkdirSync(work, { recursive: true });
const rates = { USD: 1, RUB: 90 };
fs.writeFileSync(path.join(work, 'rates.json'), JSON.stringify(rates));
const count = Number(process.env.RUST_PILOT_ROWS || 100000);
const fixture = path.join(work, 'catalog-' + count + '.json');
const db = path.join(work, 'pilot.sqlite');
if (!fs.existsSync(fixture)) { console.log('generating fixture', count); execFileSync(bin, ['gen-fixture', '--count', String(count), '--out', fixture], { stdio: 'inherit' }); }
const rowsText = fs.readFileSync(fixture, 'utf8');
const parseStart = performance.now();
const rows = JSON.parse(rowsText);
const nodeParseMs = performance.now() - parseStart;
const now = Date.now();
const importOut = JSON.parse(execFileSync(bin, ['import', '--db', db, '--input', fixture, '--reset'], { encoding: 'utf8' }).trim().split('\n').pop());
const sets = [
  ['default', {}],
  ['search', { q: 'user_0012' }],
  ['ru-linked-score', { country: ['RU'], guard: 'linked', sort: 'score' }],
  ['discount-cs2', { minDiscount: 15, cs2Prime: true, noVac: true, minBalanceUsd: 4, maxRubPerUsd: 12 }],
  ['offline-inventory', { minOfflineDays: 30, maxRubPerUsd: 15, sort: 'price_asc', withInventory: true }],
  ['games-exclude', { games: ['Rust'], excludeGames: ['Dota 2'], sort: 'discount_desc' }],
];
const iters = Number(process.env.RUST_PILOT_ITERS || 5);
let parityOk = true;
const results = [];
for (const [name, rawFilters] of sets) {
  const f = normalizeFilters(rawFilters);
  const fp = path.join(work, 'filters-' + name + '.json');
  fs.writeFileSync(fp, JSON.stringify(f));
  const rust = JSON.parse(execFileSync(bin, ['query', '--db', db, '--filters', fp, '--rates', path.join(work, 'rates.json'), '--now-ms', String(now)], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));
  const js = matchCatalog(rows, f, rates, now);
  let mismatches = 0;
  let first = null;
  if (rust.rows.length !== js.length) { mismatches = Math.max(rust.rows.length, js.length); first = { length: [rust.rows.length, js.length] }; }
  else for (let i = 0; i < js.length; i++) {
    const a = rust.rows[i], b = js[i];
    const bad = a.id !== b.id || a.persona !== b.persona || (a.dealScore == null) !== (b.dealScore == null) || (a.dealScore != null && Math.abs(a.dealScore - b.dealScore) > 1e-7) || (a.belowMedianPercent == null) !== (b.belowMedianPercent == null) || (a.belowMedianPercent != null && Math.abs(a.belowMedianPercent - b.belowMedianPercent) > 1e-7) || (a.rubPerUsd == null) !== (b.rubPerUsd == null) || (a.rubPerUsd != null && Math.abs(a.rubPerUsd - b.rubPerUsd) > 1e-9) || a.isHot !== b.isHot;
    if (bad) { mismatches++; if (!first) first = { index: i, rust: a, js: b }; }
  }
  if (mismatches) parityOk = false;
  const rustBench = JSON.parse(execFileSync(bin, ['bench', '--db', db, '--filters', fp, '--rates', path.join(work, 'rates.json'), '--now-ms', String(now), '--iterations', String(iters)], { encoding: 'utf8' }));
  const t0 = performance.now();
  let jsLast;
  for (let i = 0; i < iters; i++) jsLast = matchCatalog(rows, f, rates, now);
  const jsAvgMs = (performance.now() - t0) / iters;
  results.push({ name, count: js.length, jsAvgMs, rustAvgMs: rustBench.avgMs, rustMinMs: rustBench.minMs, rustPeakRssBytes: rustBench.peakRssBytes, mismatches, first });
  console.log(name, 'matched', js.length, 'jsAvg', jsAvgMs.toFixed(1), 'rustAvg', rustBench.avgMs.toFixed(1), 'mismatch', mismatches);
}
const mem = process.resourceUsage().maxRSS * 1024;
console.log(JSON.stringify({ count, nodeParseMs, importMs: importOut.elapsedMs, dbBytes: importOut.dbBytes, nodePeakRssBytes: mem, nodeAvgMs: results.reduce((s, x) => s + x.jsAvgMs, 0) / results.length, rustAvgMs: results.reduce((s, x) => s + x.rustAvgMs, 0) / results.length, rustPeakRssBytes: Math.max(...results.map((x) => x.rustPeakRssBytes)), parityOk, results }, null, 2));
if (!parityOk) process.exitCode = 2;

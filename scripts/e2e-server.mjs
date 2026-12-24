// Standalone demo server for Playwright: offline, fresh E2E data, workers disabled.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.e2e-data'); const cfgDir = path.join(root, '.e2e-config');
fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(cfgDir, { recursive: true, force: true });
process.env.DATA_DIR = dataDir; process.env.NFA_CONFIG_DIR = cfgDir; process.env.PORT = '3102';
process.env.HOST = '127.0.0.1'; process.env.OPEN_BROWSER = '0'; process.env.NFA_DISABLE_WORKERS = '1';
process.env.NFA_DISABLE_NETWORK = '1'; process.env.AUTO_STOP_ON_TAB_CLOSE = '0';
await import('./demo-seed.mjs');
await import('../src/index.js');

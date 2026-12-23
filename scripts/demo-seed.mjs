// Демо-данные для start-demo.bat: 4 реалистичных лота, без обращения к сети.
import { db } from '../src/db.js';
import { ensureDefaultPreset, updatePresetRow, setActivePreset, upsertCatalog, catalogCount } from '../src/core.js';
import { DEFAULT_FILTERS } from '../src/filters.js';

const now = Date.now();
let user = db.prepare('SELECT * FROM users WHERE id = 1').get();
if (!user) {
  db.prepare('INSERT INTO users (id, username, tz, onboarded, is_admin, created_at) VALUES (1, ?, ?, 0, 1, ?)').run('Демо-профиль', 'Europe/Moscow', now);
  user = db.prepare('SELECT * FROM users WHERE id = 1').get();
}
const p = ensureDefaultPreset(1);
updatePresetRow(1, p.id, { filters: DEFAULT_FILTERS });
setActivePreset(1, p.id);
db.prepare('UPDATE users SET onboarded = 1 WHERE id = 1').run();

const iso = (minutes) => new Date(now - minutes * 60_000).toISOString();
const samples = [
  { id: 990001, persona_name: 'silver_fox', price: 45, wallet_currency: 'RUB', wallet_balance: 500, level: 42, total_hours: 1340, game_count: 8, vac_banned: false, community_banned: false, trade_ban: null, limited: false, cs2_prime: true, has_knife: false, inventory_value: 230, inventory_count: 12, discount_percent: 20, last_online: iso(20), last_played: iso(90), country: 'RU', steam_guard: 'mobile', games: [{ appid: 730, name: 'Counter-Strike 2', hours: 500 }] },
  { id: 990002, persona_name: 'ghostline', price: 80, wallet_currency: 'RUB', wallet_balance: 600, level: 28, total_hours: 760, game_count: 5, vac_banned: false, community_banned: false, trade_ban: null, limited: false, cs2_prime: false, has_knife: false, inventory_value: 80, inventory_count: 5, discount_percent: 10, last_online: iso(190), last_played: iso(1500), country: 'KZ', steam_guard: 'desktop', games: [{ appid: 730, name: 'Counter-Strike 2', hours: 120 }] },
  { id: 990003, persona_name: 'night_owl', price: 65, wallet_currency: 'RUB', wallet_balance: 800, level: 15, total_hours: 410, game_count: 3, vac_banned: false, community_banned: false, trade_ban: null, limited: false, cs2_prime: false, has_knife: false, inventory_value: 40, inventory_count: 2, discount_percent: 0, last_online: iso(720), last_played: iso(60), country: 'BY', steam_guard: 'mobile', games: [{ appid: 730, name: 'Counter-Strike 2', hours: 60 }] },
  { id: 990004, persona_name: 'rusty_rust', price: 120, wallet_currency: 'USD', wallet_balance: 8, level: 54, total_hours: 2100, game_count: 12, vac_banned: true, community_banned: false, trade_ban: null, limited: false, cs2_prime: true, has_knife: true, inventory_value: 500, inventory_count: 27, discount_percent: 15, last_online: iso(45), last_played: iso(240), country: 'RU', steam_guard: 'mobile', games: [{ appid: 252490, name: 'Rust', hours: 900 }] },
];

if (catalogCount() === 0) upsertCatalog(samples, now, { replace: true, initial: true });
console.log('Демо-данные готовы. Лотов:', catalogCount());

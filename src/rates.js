import { getMeta, setMeta } from './db.js';

const ENDPOINT = 'https://open.er-api.com/v6/latest/USD';
const FALLBACK = 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';
let rates = { USD: 1, RUB: 80 };
let fetchedAt = 0;

export function getRates() {
  return rates;
}

export async function loadRates(force = false) {
  if (!force && Date.now() - fetchedAt < 12 * 3600 * 1000) return rates;
  let ok = false;
  try {
    const res = await fetch(ENDPOINT, { headers: { accept: 'application/json', 'user-agent': 'nfa-hub/1.0' }, signal: AbortSignal.timeout(15000) });
    const j = await res.json();
    if (j?.result === 'success' && j?.rates) {
      rates = { ...j.rates, USD: 1 };
      fetchedAt = Date.now();
      ok = true;
    }
  } catch {
    /* fallback ниже */
  }
  if (!ok) {
    try {
      const res = await fetch(FALLBACK, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      const j = await res.json();
      if (j?.usd) {
        rates = { ...j.usd, USD: 1 };
        fetchedAt = Date.now();
        ok = true;
      }
    } catch {
      /* ignore */
    }
  }
  if (ok) {
    try {
      setMeta('rates', JSON.stringify({ fetchedAt, rates }));
    } catch {
      /* ignore */
    }
  } else {
    try {
      const c = JSON.parse(getMeta('rates', 'null'));
      if (c?.rates) {
        rates = c.rates;
        fetchedAt = c.fetchedAt || 0;
      }
    } catch {
      /* ignore */
    }
  }
  return rates;
}

export function initRatesFromDb() {
  try {
    const c = JSON.parse(getMeta('rates', 'null'));
    if (c?.rates) {
      rates = c.rates;
      fetchedAt = c.fetchedAt || 0;
    }
  } catch {
    /* ignore */
  }
}

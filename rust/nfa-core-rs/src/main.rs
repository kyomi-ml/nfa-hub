use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::env;
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Write};
use std::path::Path;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

fn main() {
    if let Err(e) = run() {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn usage() {
    println!("nfa-core-rs — NFA Hub Rust pilot");
    println!("  import --db FILE --input catalog.json [--reset]");
    println!("  query  --db FILE --filters filters.json [--rates rates.json] [--now-ms N] [--limit N]");
    println!("  gen-fixture --count N --out catalog.json [--seed N]");
    println!("  bench  --db FILE --filters filters.json [--rates rates.json] [--now-ms N] [--iterations N]");
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 { usage(); return Ok(()); }
    let flags = parse_flags(&args[2..]);
    match args[1].as_str() {
        "import" => cmd_import(&flags),
        "query" => cmd_query(&flags),
        "gen-fixture" => cmd_gen_fixture(&flags),
        "bench" => cmd_bench(&flags),
        "--help" | "-h" => { usage(); Ok(()) }
        other => Err(format!("unknown command: {other}").into()),
    }
}

fn parse_flags(args: &[String]) -> HashMap<String, String> {
    let mut m = HashMap::new();
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if let Some(k) = a.strip_prefix("--") {
            if i + 1 < args.len() && !args[i + 1].starts_with("--") {
                m.insert(k.to_string(), args[i + 1].clone());
                i += 2;
            } else {
                m.insert(k.to_string(), "1".to_string());
                i += 1;
            }
        } else { i += 1; }
    }
    m
}

fn flag<'a>(f: &'a HashMap<String, String>, k: &str) -> Option<&'a str> { f.get(k).map(|s| s.as_str()) }
fn need<'a>(f: &'a HashMap<String, String>, k: &str) -> Result<&'a str, String> { flag(f, k).ok_or_else(|| format!("missing --{k}")) }
fn now_ms() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64 }

#[cfg(windows)]
fn peak_rss_bytes() -> u64 {
    use std::ffi::c_void;
    #[repr(C)]
    struct ProcessMemoryCounters {
        cb: u32, page_fault_count: u32, peak_working_set_size: usize, working_set_size: usize,
        quota_peak_paged_pool_usage: usize, quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize, quota_non_paged_pool_usage: usize,
        pagefile_usage: usize, peak_pagefile_usage: usize,
    }
    #[link(name = "psapi")]
    extern "system" { fn GetProcessMemoryInfo(h: *mut c_void, c: *mut ProcessMemoryCounters, cb: u32) -> i32; }
    #[link(name = "kernel32")]
    extern "system" { fn GetCurrentProcess() -> *mut c_void; }
    let mut c: ProcessMemoryCounters = unsafe { std::mem::zeroed() };
    c.cb = std::mem::size_of::<ProcessMemoryCounters>() as u32;
    unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb); c.peak_working_set_size as u64 }
}
#[cfg(not(windows))]
fn peak_rss_bytes() -> u64 { 0 }

fn open_db(path: &str) -> rusqlite::Result<Connection> {
    let c = Connection::open(path)?;
    c.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")?;
    Ok(c)
}

fn ensure_schema(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS catalog (
            id INTEGER PRIMARY KEY,
            raw TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            country TEXT,
            steam_guard TEXT,
            detail_at INTEGER
        );"
    )
}

fn cmd_import(flags: &HashMap<String, String>) -> Result<(), Box<dyn std::error::Error>> {
    let db = need(flags, "db")?;
    let input = need(flags, "input")?;
    let raw_text = fs::read_to_string(input)?;
    let rows: Vec<Value> = serde_json::from_str(&raw_text)?;
    let mut conn = open_db(db)?;
    ensure_schema(&conn)?;
    let t0 = Instant::now();
    let tx = conn.transaction()?;
    if flag(flags, "reset").is_some() { tx.execute("DELETE FROM catalog", [])?; }
    let now = now_ms();
    {
        let mut stmt = tx.prepare("INSERT INTO catalog(id, raw, updated_at, country, steam_guard) VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET raw=excluded.raw, updated_at=excluded.updated_at, country=excluded.country, steam_guard=excluded.steam_guard")?;
        for v in &rows {
            let id = v.get("id").and_then(|x| x.as_i64()).unwrap_or(0);
            if id == 0 { continue; }
            let raw = serde_json::to_string(v)?;
            let country = v.get("country").and_then(|x| x.as_str());
            let guard = v.get("steam_guard").and_then(|x| x.as_str());
            stmt.execute(params![id, raw, now, country, guard])?;
        }
    }
    tx.commit()?;
    let count: i64 = conn.query_row("SELECT count(*) FROM catalog", [], |r| r.get(0))?;
    let size = fs::metadata(db).map(|m| m.len()).unwrap_or(0);
    println!("{}", json!({"imported": rows.len(), "count": count, "dbBytes": size, "elapsedMs": t0.elapsed().as_secs_f64() * 1000.0}));
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Filters {
    q: String,
    min_price: Option<f64>, max_price: Option<f64>,
    min_balance_usd: Option<f64>, max_balance_usd: Option<f64>,
    min_rub_per_usd: Option<f64>, max_rub_per_usd: Option<f64>,
    hot_rub_per_usd: f64,
    min_level: Option<f64>, max_level: Option<f64>,
    min_hours: Option<f64>, max_hours: Option<f64>,
    min_game_count: Option<f64>, max_game_count: Option<f64>,
    with_balance: bool,
    guard: Option<String>,
    country: Vec<String>,
    no_vac: bool, no_community_ban: bool, no_trade_ban: bool, no_limited: bool,
    cs2_prime: bool, has_knife: bool, with_inventory: bool,
    has_payment: Option<bool>,
    min_inventory_value: Option<f64>, max_inventory_value: Option<f64>,
    min_discount: Option<f64>,
    wallets: Vec<String>,
    min_offline_days: Option<f64>,
    games: Vec<String>, exclude_games: Vec<String>,
    min_elo: Option<f64>, min_medals: Option<f64>,
    sort: String,
}
impl Default for Filters {
    fn default() -> Self {
        Self {
            q: String::new(), min_price: None, max_price: None,
            min_balance_usd: Some(2.0), max_balance_usd: None,
            min_rub_per_usd: None, max_rub_per_usd: Some(20.0), hot_rub_per_usd: 5.0,
            min_level: None, max_level: None, min_hours: None, max_hours: None,
            min_game_count: None, max_game_count: None,
            with_balance: true, guard: None, country: vec![],
            no_vac: false, no_community_ban: false, no_trade_ban: false, no_limited: false,
            cs2_prime: false, has_knife: false, with_inventory: false,
            has_payment: None, min_inventory_value: None, max_inventory_value: None,
            min_discount: None, wallets: vec![], min_offline_days: None,
            games: vec![], exclude_games: vec![], min_elo: None, min_medals: None,
            sort: "value".to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Derived { price: f64, usd: Option<f64>, rub_per_usd: Option<f64>, rub_value: Option<f64>, profit_rub: Option<f64>, roi_percent: Option<f64>, wallet_currency: Option<f64> }

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutRow {
    id: i64,
    persona: String,
    price: f64,
    rub_per_usd: Option<f64>,
    roi_percent: Option<f64>,
    deal_score: Option<f64>,
    below_median_percent: Option<f64>,
    is_hot: bool,
}

fn as_f64(v: Option<&Value>) -> Option<f64> {
    match v {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}
fn num0(v: Option<&Value>) -> f64 { as_f64(v).unwrap_or(0.0) }
fn truthy(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::String(s)) => !s.is_empty() && s != "0" && s != "false",
        _ => false,
    }
}
fn str_opt(v: Option<&Value>) -> Option<String> { v.and_then(|x| x.as_str()).map(|s| s.to_string()) }

fn derive(raw: &Value, rates: &HashMap<String, f64>) -> Derived {
    let price = as_f64(raw.get("price")).unwrap_or(f64::NAN);
    let cur = raw.get("wallet_currency").and_then(|x| x.as_str()).map(|s| s.to_uppercase());
    let bal_v = raw.get("wallet_balance");
    let bal = match bal_v { None | Some(Value::Null) => None, Some(Value::String(s)) if s.is_empty() => None, _ => as_f64(bal_v) };
    let rate = cur.as_ref().and_then(|c| rates.get(c).copied()).unwrap_or(f64::NAN);
    let usd = match bal {
        Some(b) if rate.is_finite() && rate > 0.0 => Some(b / rate),
        Some(b) if cur.as_deref() == Some("USD") => Some(b),
        _ => None,
    };
    let rub_per_usd = match (usd, price.is_finite()) { (Some(u), true) if u > 0.0 => Some(price / u), _ => None };
    let rub = rates.get("RUB").copied().unwrap_or(f64::NAN);
    let rub_value = match (usd, rub.is_finite()) { (Some(u), true) => Some(u * rub), _ => None };
    let profit_rub = match (rub_value, price.is_finite()) { (Some(v), true) => Some(v - price), _ => None };
    let roi_percent = match (profit_rub, price.is_finite()) { (Some(p), true) if price > 0.0 => Some(p / price * 100.0), _ => None };
    Derived { price, usd, rub_per_usd, rub_value, profit_rub, roi_percent, wallet_currency: None }
}

fn game_list(raw: &Value) -> Vec<Value> { raw.get("games").and_then(|g| g.as_array()).cloned().unwrap_or_default() }

fn has_game(raw: &Value, needle: &str) -> bool {
    let n = needle.trim().to_lowercase();
    if n.is_empty() { return false; }
    game_list(raw).iter().any(|g| {
        let appid = g.get("appid").map(|x| x.to_string().trim_matches('"').to_string()).unwrap_or_default();
        let name = g.get("name").and_then(|x| x.as_str()).unwrap_or("").to_lowercase();
        appid == n || name.contains(&n)
    })
}

fn age_days(raw: &Value, now_ms: i64) -> Option<f64> {
    let s = raw.get("last_online").and_then(|x| x.as_str())?;
    let dt = DateTime::parse_from_rfc3339(s).ok()?;
    Some((now_ms as f64 - dt.timestamp_millis() as f64) / 86_400_000.0)
}

fn g(v: Option<f64>) -> Option<f64> { v.filter(|x| x.is_finite()) }

fn matches_filters(raw: &Value, f: &Filters, rates: &HashMap<String, f64>, now: i64) -> bool {
    let d = derive(raw, rates);
    if f.with_balance && !(d.usd.is_some() && d.usd.unwrap() > 0.0) { return false; }
    if let Some(x) = g(f.min_price) { if !(d.price >= x) { return false; } }
    if let Some(x) = g(f.max_price) { if !(d.price <= x) { return false; } }
    if let Some(x) = g(f.min_balance_usd) { if !(d.usd.is_some() && d.usd.unwrap() >= x) { return false; } }
    if let Some(x) = g(f.max_balance_usd) { if !(d.usd.is_some() && d.usd.unwrap() <= x) { return false; } }
    if let Some(x) = g(f.max_rub_per_usd) { if !(d.rub_per_usd.is_some() && d.rub_per_usd.unwrap() <= x) { return false; } }
    if let Some(x) = g(f.min_rub_per_usd) { if !(d.rub_per_usd.is_some() && d.rub_per_usd.unwrap() >= x) { return false; } }
    if let Some(x) = g(f.min_level) { if !(num0(raw.get("level")) >= x) { return false; } }
    if let Some(x) = g(f.max_level) { if !(num0(raw.get("level")) <= x) { return false; } }
    if let Some(x) = g(f.min_hours) { if !(num0(raw.get("total_hours")) >= x) { return false; } }
    if let Some(x) = g(f.max_hours) { if !(num0(raw.get("total_hours")) <= x) { return false; } }
    if let Some(x) = g(f.min_game_count) { if !(num0(raw.get("game_count")) >= x) { return false; } }
    if let Some(x) = g(f.max_game_count) { if !(num0(raw.get("game_count")) <= x) { return false; } }
    if let Some(x) = g(f.min_inventory_value) { if !(num0(raw.get("inventory_value")) >= x) { return false; } }
    if let Some(x) = g(f.max_inventory_value) { if !(num0(raw.get("inventory_value")) <= x) { return false; } }
    if let Some(x) = g(f.min_discount) { if !(num0(raw.get("discount_percent")) >= x) { return false; } }
    if let Some(x) = g(f.min_elo) { if !(num0(raw.get("cs2").and_then(|c| c.get("premier_rating"))) >= x) { return false; } }
    if let Some(x) = g(f.min_medals) { if !(num0(raw.get("cs2").and_then(|c| c.get("medals"))) >= x) { return false; } }
    if let Some(x) = g(f.min_offline_days) { match age_days(raw, now) { Some(days) if days >= x => {}, _ => return false } }
    if f.no_vac && truthy(raw.get("vac_banned")) { return false; }
    if f.no_community_ban && truthy(raw.get("community_banned")) { return false; }
    if f.no_trade_ban && truthy(raw.get("trade_ban")) { return false; }
    if f.no_limited && truthy(raw.get("limited")) { return false; }
    if f.cs2_prime && !truthy(raw.get("cs2_prime")) { return false; }
    if f.has_knife && !truthy(raw.get("has_knife")) { return false; }
    if f.with_inventory && !(num0(raw.get("inventory_count")) > 0.0 || num0(raw.get("inventory_value")) > 0.0) { return false; }
    if f.has_payment == Some(true) && !truthy(raw.get("has_payment_method")) { return false; }
    if f.has_payment == Some(false) && truthy(raw.get("has_payment_method")) { return false; }
    if !f.wallets.is_empty() {
        let cur = raw.get("wallet_currency").and_then(|x| x.as_str()).map(|s| s.to_uppercase()).unwrap_or_default();
        if !f.wallets.iter().any(|w| w.to_uppercase() == cur) { return false; }
    }
    if let Some(guard) = &f.guard {
        let gv = raw.get("steam_guard").and_then(|x| x.as_str());
        let Some(gv) = gv else { return false; };
        let linked = gv != "email" && gv != "none";
        if guard == "linked" && !linked { return false; }
        if guard == "unlinked" && linked { return false; }
    }
    if !f.country.is_empty() {
        let c = raw.get("country").and_then(|x| x.as_str()).map(|s| s.to_uppercase());
        if !c.map(|c| f.country.iter().any(|x| x.to_uppercase() == c)).unwrap_or(false) { return false; }
    }
    if !f.games.is_empty() && !f.games.iter().any(|x| has_game(raw, x)) { return false; }
    if !f.exclude_games.is_empty() && f.exclude_games.iter().any(|x| has_game(raw, x)) { return false; }
    if !f.q.is_empty() {
        let needle = f.q.to_lowercase();
        let mut parts: Vec<String> = Vec::new();
        parts.push(raw.get("id").map(|x| x.to_string()).unwrap_or_default());
        parts.push(raw.get("persona_name").and_then(|x| x.as_str()).unwrap_or("").to_string());
        parts.push(raw.get("country").and_then(|x| x.as_str()).unwrap_or("").to_string());
        parts.push(raw.get("steam_guard").and_then(|x| x.as_str()).unwrap_or("").to_string());
        for gg in game_list(raw) { parts.push(gg.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string()); }
        let hay = parts.join(" ").to_lowercase();
        if !hay.contains(&needle) { return false; }
    }
    true
}

fn median_rub_per_usd(rows: &[Value], rates: &HashMap<String, f64>) -> Option<f64> {
    let mut vals: Vec<f64> = rows.iter().filter_map(|r| { let d = derive(r, rates); if d.rub_per_usd.is_some() && d.usd.unwrap_or(0.0) > 0.0 { d.rub_per_usd } else { None } }).collect();
    if vals.is_empty() { return None; }
    vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let m = vals.len() / 2;
    if vals.len() % 2 == 1 { Some(vals[m]) } else { Some((vals[m - 1] + vals[m]) / 2.0) }
}
fn inf(v: Option<f64>) -> f64 { v.filter(|x| x.is_finite()).unwrap_or(f64::INFINITY) }

fn match_catalog(rows: &[Value], f: &Filters, rates: &HashMap<String, f64>, now: i64) -> (Option<f64>, Vec<OutRow>) {
    let median = median_rub_per_usd(rows, rates);
    let hot_limit = if f.hot_rub_per_usd > 0.0 { f.hot_rub_per_usd } else { 5.0 };
    let mut matched: Vec<(Value, Derived, Option<f64>, Option<f64>)> = Vec::new();
    for raw in rows {
        if !matches_filters(raw, f, rates, now) { continue; }
        let d = derive(raw, rates);
        let gap = if let Some(m) = median { if m > 0.0 { d.rub_per_usd.map(|r| (m - r) / m * 100.0) } else { None } } else { None };
        let score = gap.map(|gp| gp + num0(raw.get("level")) * 0.25 - if truthy(raw.get("vac_banned")) { 15.0 } else { 0.0 } - if truthy(raw.get("community_banned")) { 10.0 } else { 0.0 } + if truthy(raw.get("cs2_prime")) { 1.0 } else { 0.0 });
        matched.push((raw.clone(), d, gap, score));
    }
    match f.sort.as_str() {
        "price_asc" => matched.sort_by(|a, b| a.1.price.partial_cmp(&b.1.price).unwrap_or(std::cmp::Ordering::Equal)),
        "price_desc" => matched.sort_by(|a, b| b.1.price.partial_cmp(&a.1.price).unwrap_or(std::cmp::Ordering::Equal)),
        "balance_desc" => matched.sort_by(|a, b| inf(b.1.usd).partial_cmp(&inf(a.1.usd)).unwrap_or(std::cmp::Ordering::Equal)),
        "level_desc" => matched.sort_by(|a, b| num0(b.0.get("level")).partial_cmp(&num0(a.0.get("level"))).unwrap_or(std::cmp::Ordering::Equal)),
        "hours_desc" => matched.sort_by(|a, b| num0(b.0.get("total_hours")).partial_cmp(&num0(a.0.get("total_hours"))).unwrap_or(std::cmp::Ordering::Equal)),
        "discount_desc" => matched.sort_by(|a, b| num0(b.0.get("discount_percent")).partial_cmp(&num0(a.0.get("discount_percent"))).unwrap_or(std::cmp::Ordering::Equal)),
        "newest" => matched.sort_by(|a, b| b.0.get("id").and_then(|x| x.as_i64()).unwrap_or(0).cmp(&a.0.get("id").and_then(|x| x.as_i64()).unwrap_or(0))),
        "score" => matched.sort_by(|a, b| b.3.unwrap_or(-1e9).partial_cmp(&a.3.unwrap_or(-1e9)).unwrap_or(std::cmp::Ordering::Equal)),
        _ => matched.sort_by(|a, b| inf(a.1.rub_per_usd).partial_cmp(&inf(b.1.rub_per_usd)).unwrap_or(std::cmp::Ordering::Equal)),
    }
    let out = matched.into_iter().map(|(raw, d, gap, score)| {
        let id = raw.get("id").and_then(|x| x.as_i64()).unwrap_or(0);
        let persona_name = raw.get("persona_name").and_then(|x| x.as_str()).unwrap_or("");
        OutRow { id, persona: if persona_name.is_empty() { format!("#{id}") } else { persona_name.to_string() }, price: d.price, rub_per_usd: d.rub_per_usd, roi_percent: d.roi_percent, deal_score: score, below_median_percent: gap, is_hot: d.rub_per_usd.map(|r| r <= hot_limit).unwrap_or(false) }
    }).collect();
    (median, out)
}

fn default_rates() -> HashMap<String, f64> { let mut m = HashMap::new(); m.insert("USD".to_string(), 1.0); m.insert("RUB".to_string(), 90.0); m }
fn load_rates(flags: &HashMap<String, String>) -> Result<HashMap<String, f64>, Box<dyn std::error::Error>> {
    let mut m = default_rates();
    if let Some(p) = flag(flags, "rates") { let v: Value = serde_json::from_str(&fs::read_to_string(p)?)?; if let Some(o) = v.as_object() { for (k, x) in o { if let Some(n) = as_f64(Some(x)) { m.insert(k.clone(), n); } } } }
    Ok(m)
}
fn load_rows(db: &str) -> Result<Vec<Value>, Box<dyn std::error::Error>> {
    let conn = open_db(db)?;
    let mut stmt = conn.prepare("SELECT raw FROM catalog ORDER BY id")?;
    let it = stmt.query_map([], |r| r.get::<_, String>(0))?;
    let mut out = Vec::new();
    for s in it { out.push(serde_json::from_str::<Value>(&s?)?); }
    Ok(out)
}

fn cmd_query(flags: &HashMap<String, String>) -> Result<(), Box<dyn std::error::Error>> {
    let db = need(flags, "db")?;
    let filters_path = need(flags, "filters")?;
    let f: Filters = serde_json::from_str(&fs::read_to_string(filters_path)?)?;
    let rates = load_rates(flags)?;
    let now = flag(flags, "now-ms").and_then(|s| s.parse::<i64>().ok()).unwrap_or_else(now_ms);
    let rows = load_rows(db)?;
    let (median, mut out) = match_catalog(&rows, &f, &rates, now);
    if let Some(l) = flag(flags, "limit").and_then(|s| s.parse::<usize>().ok()) { out.truncate(l); }
    println!("{}", json!({"medianRubPerUsd": median, "count": out.len(), "rows": out}));
    Ok(())
}

fn cmd_bench(flags: &HashMap<String, String>) -> Result<(), Box<dyn std::error::Error>> {
    let db = need(flags, "db")?;
    let f: Filters = serde_json::from_str(&fs::read_to_string(need(flags, "filters")?)?)?;
    let rates = load_rates(flags)?;
    let now = flag(flags, "now-ms").and_then(|s| s.parse::<i64>().ok()).unwrap_or_else(now_ms);
    let iterations = flag(flags, "iterations").and_then(|s| s.parse::<usize>().ok()).unwrap_or(10);
    let t_read = Instant::now();
    let rows = load_rows(db)?;
    let read_ms = t_read.elapsed().as_secs_f64() * 1000.0;
    let mut times = Vec::new();
    let mut last = 0usize;
    for _ in 0..iterations {
        let t = Instant::now();
        let (_m, out) = match_catalog(&rows, &f, &rates, now);
        times.push(t.elapsed().as_secs_f64() * 1000.0);
        last = out.len();
    }
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let avg = times.iter().sum::<f64>() / times.len() as f64;
    println!("{}", json!({"rows": rows.len(), "matched": last, "iterations": iterations, "readMs": read_ms, "minMs": times[0], "avgMs": avg, "maxMs": times[times.len()-1], "peakRssBytes": peak_rss_bytes()}));
    Ok(())
}

fn rnd(state: &mut u64) -> u64 { *state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); *state }
fn pick<'a>(arr: &'a [&'a str], state: &mut u64) -> &'a str { arr[(rnd(state) as usize) % arr.len()] }

fn cmd_gen_fixture(flags: &HashMap<String, String>) -> Result<(), Box<dyn std::error::Error>> {
    let count = flag(flags, "count").and_then(|s| s.parse::<usize>().ok()).unwrap_or(1000);
    let out = need(flags, "out")?;
    let mut state = flag(flags, "seed").and_then(|s| s.parse::<u64>().ok()).unwrap_or(42);
    let now = now_ms();
    let countries = ["RU", "KZ", "BY", "UA", "US", "DE"];
    let games = ["Counter-Strike 2", "Rust", "Dota 2", "PUBG: BATTLEGROUNDS", "Apex Legends", "Valve Index"];
    let guards = ["mobile", "desktop", "email", "none"];
    let wallets = ["RUB", "RUB", "RUB", "USD"];
    if let Some(p) = Path::new(out).parent() { fs::create_dir_all(p)?; }
    let file = File::create(out)?;
    let mut w = BufWriter::new(file);
    write!(w, "[")?;
    for i in 0..count {
        if i > 0 { write!(w, ",")?; }
        let id = 1_000_000 + i as i64;
        let persona = format!("user_{i:06}");
        let price = (20 + (rnd(&mut state) % 1900)) as f64;
        let cur = wallets[(rnd(&mut state) as usize) % wallets.len()];
        let bal = if cur == "USD" { ((rnd(&mut state) % 200) as f64) / 10.0 } else { ((rnd(&mut state) % 3000) as f64) / 10.0 };
        let level = (rnd(&mut state) % 120) as i64;
        let hours = rnd(&mut state) % 5000;
        let game_count = 1 + rnd(&mut state) % 15;
        let age_days = (rnd(&mut state) % 1000) as i64;
        let online = DateTime::<Utc>::from_timestamp_millis(now - age_days * 86_400_000).unwrap_or_else(Utc::now).to_rfc3339_opts(SecondsFormat::Secs, true);
        let g1 = pick(&games, &mut state); let g2 = pick(&games, &mut state);
        let raw = json!({
            "id": id, "persona_name": persona, "price": price, "wallet_currency": cur, "wallet_balance": bal,
            "level": level, "total_hours": hours, "game_count": game_count,
            "vac_banned": (rnd(&mut state) % 30) == 0, "community_banned": (rnd(&mut state) % 40) == 0,
            "trade_ban": if (rnd(&mut state) % 50) == 0 { json!(true) } else { json!(null) },
            "limited": (rnd(&mut state) % 20) == 0, "cs2_prime": (rnd(&mut state) % 3) != 0,
            "has_knife": (rnd(&mut state) % 10) == 0, "inventory_value": (rnd(&mut state) % 1000),
            "inventory_count": (rnd(&mut state) % 40), "discount_percent": (rnd(&mut state) % 60),
            "last_online": online, "country": pick(&countries, &mut state), "steam_guard": pick(&guards, &mut state),
            "has_payment_method": (rnd(&mut state) % 2) == 0,
            "games": [{"appid": 730, "name": g1, "hours": (rnd(&mut state) % 800)}, {"appid": 570, "name": g2, "hours": (rnd(&mut state) % 200)}],
            "cs2": {"premier_rating": (rnd(&mut state) % 30000), "medals": (rnd(&mut state) % 40)}
        });
        serde_json::to_writer(&mut w, &raw)?;
    }
    write!(w, "]")?; w.flush()?;
    println!("{}", json!({"out": out, "count": count}));
    Ok(())
}

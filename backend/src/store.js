// Persistence layer (spec §51 database model). Default: embedded JSON store with
// atomic writes (zero-infra local dev). When WEBSITE_CLOSER_DATABASE_URL points
// at PostgreSQL, the same collection API is served by the Postgres adapter.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

export const COLLECTIONS = [
  'users', 'projects', 'snapshots', 'crawlJobs', 'urls', 'assets', 'assetRefs',
  'proxies', 'cookies', 'crawlLogs', 'audit', 'sites', 'sessions',
  'browserSessions', 'notifications', 'webhooks', 'settings',
];

export function uid(prefix = '') {
  return prefix + crypto.randomUUID();
}
export function now() { return new Date().toISOString(); }

class JsonStore {
  constructor(file) {
    this.file = file;
    this.data = {};
    for (const c of COLLECTIONS) this.data[c] = [];
    if (fs.existsSync(file)) {
      try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* corrupted -> start fresh, keep backup */ fs.renameSync(file, file + '.corrupt-' + Date.now()); }
    }
    this._dirty = false;
    this._timer = null;
  }
  all(c) { return this.data[c]; }
  find(c, pred) { return this.data[c].find(pred); }
  filter(c, pred) { return this.data[c].filter(pred); }
  insert(c, row) { this.data[c].push(row); this._schedule(); return row; }
  update(c, id, patch) {
    const row = this.data[c].find(r => r.id === id);
    if (row) { Object.assign(row, patch); this._schedule(); }
    return row;
  }
  remove(c, pred) {
    const before = this.data[c].length;
    this.data[c] = this.data[c].filter(r => !pred(r));
    if (this.data[c].length !== before) this._schedule();
    return before - this.data[c].length;
  }
  _schedule() {
    this._dirty = true;
    if (!this._timer) this._timer = setTimeout(() => this.flush(), 250);
  }
  flush() {
    if (!this._dirty) return;
    this._dirty = false;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

// PostgreSQL adapter: same interface, backed by a single JSONB document per
// collection (schema in backend-java Flyway migration is the normalised form).
class PostgresStore extends JsonStore {
  constructor(file) {
    super(file);
    this.pg = null;
    this.ready = false;
  }
  async init() {
    const { default: pg } = await import('pg').catch(() => ({ default: null }));
    if (!pg) { console.warn('[store] pg driver not installed; falling back to JSON store'); return; }
    this.pg = new pg.Pool({ connectionString: config.databaseUrl });
    await this.pg.query(`CREATE TABLE IF NOT EXISTS website_closer_kv (collection TEXT PRIMARY KEY, rows JSONB NOT NULL)`);
    for (const c of COLLECTIONS) {
      const { rows } = await this.pg.query('SELECT rows FROM website_closer_kv WHERE collection=$1', [c]);
      if (rows.length) this.data[c] = rows[0].rows;
      else await this.pg.query('INSERT INTO website_closer_kv(collection, rows) VALUES($1,$2)', [c, JSON.stringify(this.data[c])]);
    }
    this.ready = true;
    console.log('[store] PostgreSQL adapter active');
  }
  async flush() {
    if (!this._dirty || !this.pg) return;
    this._dirty = false;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    for (const c of COLLECTIONS) {
      await this.pg.query('UPDATE website_closer_kv SET rows=$2 WHERE collection=$1', [c, JSON.stringify(this.data[c])]).catch(() => {});
    }
  }
}

export const store = config.databaseUrl ? new PostgresStore(config.dbPath) : new JsonStore(config.dbPath);
export async function initStore() { if (store.init) await store.init(); }

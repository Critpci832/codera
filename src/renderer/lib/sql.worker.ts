/// <reference lib="webworker" />
// SQLite (sql.js / WebAssembly) in a worker: keeps learner queries off the UI thread and
// lets the app terminate a runaway query (e.g. an infinite recursive CTE).
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { runSqlChecks, type SqlDb } from '../../shared/sqlcheck';

let SQL: any = null;
const sessions = new Map<string, any>();
async function ready() { if (!SQL) SQL = await initSqlJs({ locateFile: () => wasmUrl }); return SQL; }

function schemaOf(db: any): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const t = db.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  for (const [name] of t[0]?.values ?? []) {
    const cols = db.exec(`PRAGMA table_info("${String(name).replace(/"/g, '""')}")`);
    out[String(name)] = (cols[0]?.values ?? []).map((r: any[]) => `${r[1]}${r[2] ? ' ' + r[2] : ''}${r[5] ? ' PK' : ''}`);
  }
  return out;
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, op } = ev.data;
  try {
    const S = await ready();
    if (op === 'open' || op === 'reset') {
      const { key, setup } = ev.data;
      sessions.get(key)?.close();
      const db = new S.Database();
      db.run('PRAGMA foreign_keys = ON;');
      if (setup) db.exec(setup);
      sessions.set(key, db);
      postMessage({ id, ok: true, schema: schemaOf(db) });
    } else if (op === 'exec') {
      const { key, sql, setup } = ev.data;
      let db = sessions.get(key);
      if (!db) { db = new S.Database(); db.run('PRAGMA foreign_keys = ON;'); if (setup) db.exec(setup); sessions.set(key, db); }
      const t0 = performance.now();
      try {
        const sets = db.exec(sql);
        postMessage({ id, ok: true, sets, changes: db.getRowsModified(), ms: performance.now() - t0, schema: schemaOf(db) });
      } catch (e: any) {
        postMessage({ id, ok: false, error: String(e?.message || e), schema: schemaOf(db) });
      }
    } else if (op === 'check') {
      const { setup, learner, solution, checks } = ev.data;
      const make = (): SqlDb => { const db = new S.Database(); db.run('PRAGMA foreign_keys = ON;'); return db; };
      const r = runSqlChecks(make, setup, learner, solution, checks);
      postMessage({ id, ok: true, ...r });
    }
  } catch (e: any) {
    postMessage({ id, ok: false, error: String(e?.message || e) });
  }
};

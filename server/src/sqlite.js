// The database: better-sqlite3 on servers; Node's own SQLite (node:sqlite) where native modules can't be built,
// like inside the Android and desktop apps. Both are used through the better-sqlite3 calls the app needs.
import { createRequire } from 'node:module';

export async function openDatabase(file) {
  if (process.env.OHB_SQLITE !== 'node') {
    try {
      const { default: Database } = await import('better-sqlite3');
      return new Database(file);
    } catch (e) {
      if (process.env.OHB_SQLITE === 'better') throw e;
    }
  }
  return new NodeSqlite(file);
}

class NodeSqlite {
  constructor(file) {
    // node:sqlite prints an "experimental" warning on some Node versions; it is the same SQLite underneath
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
    this.d = new DatabaseSync(file);
    this.depth = 0;
    this.engine = 'node:sqlite';
  }
  prepare(sql) {
    const st = this.d.prepare(sql);
    return {
      get: (...a) => st.get(...a),
      all: (...a) => st.all(...a),
      run: (...a) => st.run(...a),
      iterate: (...a) => st.iterate(...a),
    };
  }
  exec(sql) { this.d.exec(sql); return this; }
  pragma(s) { this.d.exec(`PRAGMA ${s}`); }
  close() { this.d.close(); }
  /** like better-sqlite3: returns a function that runs fn in a transaction (nested ones use savepoints) */
  transaction(fn) {
    return (...args) => {
      const sp = `sp${this.depth}`;
      this.d.exec(this.depth ? `SAVEPOINT ${sp}` : 'BEGIN');
      this.depth++;
      try {
        const r = fn(...args);
        this.depth--;
        this.d.exec(this.depth ? `RELEASE ${sp}` : 'COMMIT');
        return r;
      } catch (e) {
        this.depth--;
        this.d.exec(this.depth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
        throw e;
      }
    };
  }
}

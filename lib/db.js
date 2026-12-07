import pg from 'pg';
let pool;
export function db() { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing'); if (!pool) pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 60000 }); return pool; }
export const q = (sql, args = []) => db().query(sql, args);
export async function tx(fn) { const c = await db().connect(); try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } }
export async function limit(key, max, seconds) { const { rows } = await q(`INSERT INTO rate_limits(key,hits,expires_at) VALUES($1,1,now()+$2*interval '1 second') ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN rate_limits.expires_at<=now() THEN 1 ELSE rate_limits.hits+1 END, expires_at=CASE WHEN rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE rate_limits.expires_at END RETURNING hits`, [key, seconds]); if (rows[0].hits > max) { const e = new Error('Too many requests. Try again later.'); e.status = 429; throw e; } }

// Reads open bulk place datasets (GeoParquet on public object storage) with DuckDB, without downloading them:
// DuckDB fetches only the row groups whose bounding boxes overlap the city. One query per dataset per city is
// shared by the hotel and the attraction calls, like the Overpass request in osm.mjs.
//
// @duckdb/node-api is an optional dependency. Without it the bulk sources stay off and say what they need.

let mod; // undefined = not tried yet, null = not installed
async function duckdb() {
  if (mod === undefined) mod = await import('@duckdb/node-api').catch(() => null);
  return mod;
}
/** Whether the optional package is installed, without loading it. */
export const duckInstalled = (() => { try { import.meta.resolve('@duckdb/node-api'); return true; } catch { return false; } })();

/** Every DuckDB value as plain JSON: BigInt → Number, lists and structs → arrays and objects (via to_json in SQL). */
const plain = (v) => (typeof v === 'bigint' ? Number(v) : v);

export function createDuck({ setup = [] } = {}) {
  let conn;
  const cache = new Map();
  async function connect() {
    if (!conn) {
      const m = await duckdb();
      if (!m) throw new Error('@duckdb/node-api is not installed (npm install @duckdb/node-api)');
      const inst = await m.DuckDBInstance.create(':memory:');
      conn = await inst.connect();
      await conn.run('INSTALL httpfs; LOAD httpfs;');
      for (const s of setup) await conn.run(s);
    }
    return conn;
  }
  /** Run a query once per key (concurrent callers share it; a failure is forgotten so the next call retries). */
  function query(key, sql) {
    if (!cache.has(key)) {
      const p = (async () => {
        const c = await connect();
        const res = await c.runAndReadAll(sql);
        return res.getRowObjects().map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)])));
      })();
      cache.set(key, p);
      const forget = () => setTimeout(() => cache.delete(key), 120000).unref?.();
      p.then(forget, () => cache.delete(key));
    }
    return cache.get(key);
  }
  return { query, connect };
}

/** Latitude/longitude box around a city, for row-group pruning; the exact circle is applied afterwards. */
export function cityBox(city) {
  const dLat = city.radiusKm / 111.32;
  const dLng = city.radiusKm / (111.32 * Math.max(0.2, Math.cos((city.lat * Math.PI) / 180)));
  const f = (x) => Number(x).toFixed(6);
  return { s: f(city.lat - dLat), n: f(city.lat + dLat), w: f(city.lng - dLng), e: f(city.lng + dLng) };
}

/** True when a point lies within the city's radius. */
export function inCity(city, lat, lng) {
  const dy = (lat - city.lat) * 111.32, dx = (lng - city.lng) * 111.32 * Math.cos((city.lat * Math.PI) / 180);
  return Math.hypot(dx, dy) <= city.radiusKm;
}

/** Parse a to_json() column; DuckDB returns JSON as text. */
export const json = (v) => { if (v == null) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };

/** SQL string literal. Only used for values from configuration, never from requests. */
export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

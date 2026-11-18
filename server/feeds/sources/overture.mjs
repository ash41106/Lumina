// Overture Maps Places: 60M+ places blended from Meta, Microsoft, AllThePlaces, Foursquare, OpenTravel and others,
// each with a GERS ID that stays stable across releases. Read straight from Overture's public GeoParquet release
// with DuckDB (no account, no download). Licence: CDLA Permissive 2.0, with per-record licences in `sources`.
//
// The GERS ID is kept as the listing's source id, so a golden record that includes an Overture listing can carry
// the ID the travel industry is converging on (OpenTravel Alliance joined Overture in 2026).
import { hasLatin, validCoord, firstPhone, httpUrl, dropRepeatedNames } from '../normalize.mjs';
import { cityBox, inCity, json, lit, duckInstalled } from '../duck.mjs';

const STAY = ['hotel', 'resort', 'lodging', 'motel', 'hostel', 'inn', 'bed_and_breakfast', 'guest_house'];
const SIGHT = ['museum', 'historic_site', 'monument', 'amusement_park', 'amusement_attraction', 'zoo', 'aquarium', 'garden', 'botanical_garden',
  'castle', 'palace', 'religious_landmark', 'science_attraction', 'animal_attraction', 'national_park', 'memorial_site', 'landmark_and_historical_building',
  'tourist_attraction', 'observatory', 'planetarium', 'water_park', 'theme_park'];
const STAY_SET = new Set(STAY);
const RELEASE = /^\d{4}-\d{2}-\d{2}\.\d+$/;

/** The newest release, from Overture's STAC catalogue (or OVERTURE_RELEASE to pin one). */
async function release(http, env) {
  if (env.OVERTURE_RELEASE) {
    if (!RELEASE.test(env.OVERTURE_RELEASE)) throw new Error('OVERTURE_RELEASE must look like 2026-10-21.0');
    return env.OVERTURE_RELEASE;
  }
  const cat = await http('https://stac.overturemaps.org/catalog.json', { timeoutMs: 20000 });
  if (!RELEASE.test(cat?.latest || '')) throw new Error('Overture did not name its latest release');
  return cat.latest;
}

async function places(city, { http, env, bulk }) {
  const rel = await release(http, env);
  const b = cityBox(city);
  const minConf = Math.min(1, Math.max(0, Number(env.OVERTURE_MIN_CONFIDENCE) || 0.6));
  const cats = [...STAY, ...SIGHT].map(lit).join(', ');
  const sql = `SELECT id, to_json(names) AS names, confidence, to_json(websites) AS websites, to_json(phones) AS phones,
      to_json(addresses) AS addresses, basic_category AS cat, (bbox.ymin + bbox.ymax) / 2 AS lat, (bbox.xmin + bbox.xmax) / 2 AS lng,
      to_json(sources) AS sources
    FROM read_parquet(${lit(`s3://overturemaps-us-west-2/release/${rel}/theme=places/type=place/*`)}, hive_partitioning = 1)
    WHERE bbox.xmin BETWEEN ${b.w} AND ${b.e} AND bbox.ymin BETWEEN ${b.s} AND ${b.n}
      AND basic_category IN (${cats}) AND confidence >= ${minConf}
      AND (operating_status IS NULL OR operating_status = 'open')`;
  const rows = await bulk.query(`${rel}:${b.s}:${b.w}:${b.n}:${b.e}:${minConf}`, sql);
  return { rel, rows };
}

/** English name when Overture has one, else the primary name, as long as the matcher can read it. */
function nameOf(names) {
  const common = names?.common;
  const en = Array.isArray(common) ? common.find((x) => x.key === 'en')?.value : common?.en;
  return [en, names?.primary].find(hasLatin) || null;
}

/** Other readable names: other languages' common names, and alternate or official name rules. Not short names. */
function aliasesOf(names, name) {
  const common = names?.common;
  const values = Array.isArray(common) ? common.map((x) => x.value) : Object.values(common || {});
  const rules = (names?.rules || []).filter((r) => r && /^(alternate|official)$/.test(r.variant || '')).map((r) => r.value);
  return [...new Set([names?.primary, ...values, ...rules])].filter((x) => typeof x === 'string' && x !== name && hasLatin(x) && x.length <= 80).slice(0, 5);
}

function base(row, city) {
  const names = json(row.names);
  const name = nameOf(names);
  if (!name || !validCoord(row.lat, row.lng) || !inCity(city, row.lat, row.lng)) return null;
  const a = (json(row.addresses) || [])[0] || {};
  const address = [a.freeform, a.locality, a.postcode].filter(Boolean).join(', ') || null;
  const datasets = [...new Set((json(row.sources) || []).map((s) => s.dataset).filter(Boolean))];
  return {
    sourceId: row.id, name, aliases: aliasesOf(names, name), lat: row.lat, lng: row.lng, address,
    phone: firstPhone((json(row.phones) || [])[0]), url: httpUrl((json(row.websites) || [])[0]),
    images: [], description: '', _truth: null, gers: row.id, confidence: Math.round(row.confidence * 1000) / 1000, via: datasets,
  };
}

export const overture = {
  id: 'overture', name: 'Overture Maps', color: '#0ea5e9', kind: 'content', bulk: true,
  licence: 'CDLA Permissive 2.0', homepage: 'https://docs.overturemaps.org/attribution/',
  needs: duckInstalled ? [] : ['@duckdb/node-api'],
  bulkSetup: ["SET s3_region = 'us-west-2'"],
  enabled: (env) => duckInstalled && env.LUMINA_OVERTURE !== 'off',

  async hotels(city, ctx) {
    const { rows } = await places(city, ctx);
    const records = [];
    let skipped = 0;
    for (const row of rows) {
      if (!STAY_SET.has(row.cat)) continue;
      const b = base(row, city);
      if (!b) { skipped++; continue; }
      records.push({ ...b, stars: null, rating: null, amenities: [], category: row.cat, brand: null, rooms: null });
    }
    const { kept, dropped } = dropRepeatedNames(records);
    return { records: kept, skipped: skipped + dropped };
  },

  async attractions(city, ctx) {
    const { rows } = await places(city, ctx);
    const records = [];
    let skipped = 0;
    for (const row of rows) {
      if (STAY_SET.has(row.cat)) continue;
      const b = base(row, city);
      if (!b) { skipped++; continue; }
      const { name, ...rest } = b;
      records.push({ ...rest, title: name, category: row.cat, hours: null, fee: null });
    }
    return { records, skipped };
  },
};

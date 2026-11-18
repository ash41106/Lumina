// Foursquare Open Source Places: 100M+ places, Apache 2.0. Read with DuckDB straight from GeoParquet.
//
// Foursquare now serves current releases through a gated Hugging Face dataset. By default Lumina reads the open
// copy on Source Cooperative (a November 2024 snapshot, no account needed). To use a current release, accept the
// terms on huggingface.co/datasets/foursquare/fsq-os-places and set:
//   FSQ_PLACES_PARQUET=hf://datasets/foursquare/fsq-os-places/release/dt=<date>/places/parquet/*.parquet
//   HF_TOKEN=<your Hugging Face token>
import { hasLatin, validCoord, firstPhone, httpUrl, dropRepeatedNames } from '../normalize.mjs';
import { cityBox, inCity, json, lit, duckInstalled } from '../duck.mjs';

const SNAPSHOT = 's3://fused/fsq-os-places/2024-11-19/places/*.parquet';
const STAY = /^Travel and Transportation > Lodging( > (Hotel|Resort|Hostel|Bed and Breakfast|Motel|Inn|Boutique Hotel|Guest House))?$/;
const SIGHT = /^(Arts and Entertainment > (Museum|Zoo|Aquarium|Amusement Park|Theme Park|Water Park|Planetarium)|Landmarks and Outdoors > (Monument|Historic and Protected Site|Scenic Lookout|Memorial Site|Palace|Castle|Botanical Garden))( > .*)?$/;
// The same patterns in SQL, so only relevant rows cross the network.
const SQL_RE = "'^(Travel and Transportation > Lodging|Arts and Entertainment > (Museum|Zoo|Aquarium|Amusement Park|Theme Park|Water Park|Planetarium)|Landmarks and Outdoors > (Monument|Historic and Protected Site|Scenic Lookout|Memorial Site|Palace|Castle|Botanical Garden))'";

const path = (env) => env.FSQ_PLACES_PARQUET || SNAPSHOT;

async function places(city, { env, bulk }) {
  const b = cityBox(city);
  const sql = `SELECT fsq_place_id AS id, name, latitude AS lat, longitude AS lng, address, locality, postcode, tel, website,
      to_json(fsq_category_labels) AS labels, date_refreshed
    FROM read_parquet(${lit(path(env))})
    WHERE latitude BETWEEN ${b.s} AND ${b.n} AND longitude BETWEEN ${b.w} AND ${b.e} AND date_closed IS NULL
      AND len(list_filter(fsq_category_labels, x -> regexp_matches(x, ${SQL_RE}))) > 0`;
  return bulk.query(`${path(env)}:${b.s}:${b.w}:${b.n}:${b.e}`, sql);
}

function base(row, city) {
  if (!hasLatin(row.name) || !validCoord(row.lat, row.lng) || !inCity(city, row.lat, row.lng)) return null;
  return {
    sourceId: row.id, name: row.name, lat: row.lat, lng: row.lng,
    address: [row.address, row.locality, row.postcode].filter(Boolean).join(', ') || null,
    phone: firstPhone(row.tel), url: httpUrl(row.website && !/^https?:/i.test(row.website) ? `http://${row.website}` : row.website),
    images: [], description: '', _truth: null, refreshed: row.date_refreshed || null,
  };
}

const labels = (row) => json(row.labels) || [];

export const foursquare = {
  id: 'foursquare', name: 'Foursquare OS Places', color: '#f97316', kind: 'content', bulk: true,
  licence: 'Apache 2.0', homepage: 'https://docs.foursquare.com/data-products/docs/fsq-places-open-source',
  needs: duckInstalled ? [] : ['@duckdb/node-api'],
  note: 'Open snapshot of 19 Nov 2024 unless FSQ_PLACES_PARQUET points at a current release.',
  bulkSetup: (env) => (path(env).startsWith('hf://')
    ? [`CREATE SECRET hf (TYPE huggingface, TOKEN ${lit(env.HF_TOKEN || '')})`]
    : ["SET s3_region = 'us-west-2'", "SET s3_endpoint = 'data.source.coop'", "SET s3_url_style = 'path'"]),
  enabled: (env) => duckInstalled && env.LUMINA_FOURSQUARE !== 'off',

  async hotels(city, ctx) {
    const rows = await places(city, ctx);
    const records = [];
    let skipped = 0;
    for (const row of rows) {
      const stay = labels(row).find((l) => STAY.test(l));
      if (!stay) continue;
      const b = base(row, city);
      if (!b) { skipped++; continue; }
      records.push({ ...b, stars: null, rating: null, amenities: [], category: stay.split(' > ').pop().toLowerCase(), brand: null, rooms: null });
    }
    const { kept, dropped } = dropRepeatedNames(records);
    return { records: kept, skipped: skipped + dropped };
  },

  async attractions(city, ctx) {
    const rows = await places(city, ctx);
    const records = [];
    let skipped = 0;
    for (const row of rows) {
      const ls = labels(row);
      const sight = ls.find((l) => SIGHT.test(l));
      if (!sight || ls.some((l) => STAY.test(l))) continue;
      const b = base(row, city);
      if (!b) { skipped++; continue; }
      const { name, ...rest } = b;
      records.push({ ...rest, title: name, category: sight.split(' > ').pop().toLowerCase(), hours: null, fee: null });
    }
    return { records, skipped };
  },
};

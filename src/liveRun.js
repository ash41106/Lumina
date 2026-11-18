import { useCallback, useEffect, useState } from 'react';
import { runPipeline, resolveEntities } from './engine/pipeline.js';

const randomSeed = () => Math.floor(Math.random() * 900000) + 1000;

let realPromise;
/** Real hotel listings collected by tools/scrape_hotels.py (Scrapling → Wikivoyage). Resolves to null if the file is absent. */
export function loadRealHotels() {
  realPromise ||= fetch('/data/real-hotels.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d && d.cities && Object.values(d.cities).some((c) => c.length) ? d : null))
    .catch(() => null);
  return realPromise;
}

/**
 * The engine's result on the stored live catalogue (open data), computed on the server. Null while loading, when
 * the server is not running, or when no city has been fetched yet: the caller then shows simulated numbers, labelled.
 */
export function useCatalogueSummary() {
  const [summary, setSummary] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/feeds/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d && !d.empty && d.listings) setSummary(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return summary;
}

/** Runs the real engine on a small fresh world. Uses real hotels when available. Powers the public pages' live numbers. */
export function useLiveRun(hotelsPerCity = 14) {
  const [seed, setSeed] = useState(randomSeed);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let alive = true;
    setBusy(true);
    loadRealHotels().then((real) => runPipeline({ seed, hotelsPerCity, noise: 1, source: real ? 'real' : 'generated' }, null, real?.cities).then((run) => {
      if (!alive) return;
      const resolved = resolveEntities(run, 0.8, {});
      const contested = resolved.entities.filter((e) => e.leadOffers.length > 1);
      const spreads = contested.map((e) => { const p = e.leadOffers.map((o) => o.price); return (Math.max(...p) - Math.min(...p)) / Math.max(...p); });
      setState({ run, resolved, seed, real: !!real, avgSpread: spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : 0 });
      setBusy(false);
    }));
    return () => { alive = false; };
  }, [seed, hotelsPerCity]);
  const rerun = useCallback(() => setSeed(randomSeed()), []);
  return { live: state, busy, rerun };
}

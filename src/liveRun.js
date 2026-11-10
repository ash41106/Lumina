import { useCallback, useEffect, useState } from 'react';
import { runPipeline, resolveEntities } from './engine/pipeline.js';

const randomSeed = () => Math.floor(Math.random() * 900000) + 1000;

/** Runs the real engine on a small freshly generated world. Used for the public pages' live numbers. */
export function useLiveRun(hotelsPerCity = 14) {
  const [seed, setSeed] = useState(randomSeed);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let alive = true;
    setBusy(true);
    runPipeline({ seed, hotelsPerCity, noise: 1 }).then((run) => {
      if (!alive) return;
      const resolved = resolveEntities(run, 0.8, {});
      const contested = resolved.entities.filter((e) => e.leadOffers.length > 1);
      const spreads = contested.map((e) => { const p = e.leadOffers.map((o) => o.price); return (Math.max(...p) - Math.min(...p)) / Math.max(...p); });
      setState({ run, resolved, seed, avgSpread: spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : 0 });
      setBusy(false);
    });
    return () => { alive = false; };
  }, [seed, hotelsPerCity]);
  const rerun = useCallback(() => setSeed(randomSeed()), []);
  return { live: state, busy, rerun };
}

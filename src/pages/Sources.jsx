import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, KeyRound, Loader2, MapPin, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Card, fmt } from '../components/ui';
import { api } from '../auth';

const ago = (t) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const KIND = { hotel: 'hotels', tour: 'attractions' };

export default function Sources({ feed }) {
  const { status, refresh } = feed;
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!status) return <Card><div className="row small dim"><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Loading sources…</div></Card>;

  const act = async (fn) => { setBusy(true); setError(''); try { await fn(); await refresh(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  const add = (e) => { e.preventDefault(); if (name.trim()) act(async () => { await api('/feeds/cities', { method: 'POST', body: { name } }); setName(''); }); };
  const jobFor = (id) => status.jobs.find((j) => j.cityId === id);
  const total = (src, kind) => status.cities.reduce((a, c) => a + (c.counts.find((x) => x.source === src && x.kind === kind)?.n || 0), 0);
  const lastRun = (src) => status.runs.find((r) => r.source === src);
  const cityName = (id) => status.cities.find((c) => c.id === id)?.name || '—';

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card>
        <h3><MapPin size={16} /> Cities in the live catalogue</h3>
        <p className="sub">Type any city. Lumina looks it up, then fetches its hotels and attractions from every connected source. A city usually takes one to two minutes.</p>
        <form className="ask-form" onSubmit={add}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a city, for example Lisbon" maxLength={80} aria-label="City name" data-testid="sources-add-input" />
          <button className="btn primary" disabled={busy || !name.trim() || status.cities.length >= status.maxCities} data-testid="sources-add-btn">{busy ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Plus size={14} />} Add city</button>
        </form>
        {error && <div className="small bad-text" style={{ marginTop: 8 }} role="alert">{error}</div>}
        {!status.cities.length && <div className="small dim" style={{ marginTop: 14 }}>No cities yet. Add one to start working with live data.</div>}
        <div className="grid g3" style={{ marginTop: 14 }} data-testid="sources-cities">
          {status.cities.map((c) => {
            const job = jobFor(c.id);
            const at = Math.max(0, ...c.counts.map((x) => x.at));
            return (
              <motion.div key={c.id} className="rec" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} data-testid={`sources-city-${c.name}`}>
                <div className="row between"><div className="nm">{c.name}</div><span className="small dim">{c.country}</span></div>
                <div className="meta">{fmt(c.counts.filter((x) => x.kind === 'hotel').reduce((a, x) => a + x.n, 0))} hotel listings · {fmt(c.counts.filter((x) => x.kind === 'tour').reduce((a, x) => a + x.n, 0))} attraction listings</div>
                {job
                  ? <div className="small row" style={{ gap: 6, marginTop: 8 }}><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> {job.state === 'queued' ? 'Waiting in queue' : `Fetching ${job.step || '…'}`}</div>
                  : <div className="small dim" style={{ marginTop: 8 }}>Fetched {ago(at)}</div>}
                <div className="row" style={{ gap: 6, marginTop: 10 }}>
                  <button className="persona" disabled={busy || !!job} onClick={() => act(() => api('/feeds/refresh', { method: 'POST', body: { cityId: c.id } }))}><RefreshCw size={12} /> Refresh</button>
                  <button className="persona" disabled={busy || !!job} onClick={() => act(() => api('/feeds/cities', { method: 'DELETE', body: { cityId: c.id } }))} aria-label={`Remove ${c.name}`}><Trash2 size={12} /> Remove</button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </Card>

      <Card>
        <h3>Connected sources</h3>
        <p className="sub">Content sources supply names, addresses, coordinates, phones, photos and descriptions. Pricing suppliers add rooms, rates, cancellation and payment terms once their API keys are set in the server's <span className="mono">.env</span> file. Every pricing supplier is asked for the same stay ({status.stay.checkIn}, {status.stay.nights} night{status.stay.nights > 1 ? 's' : ''}, {status.stay.adults} adults) and prices are converted to US dollars at the day's rate, so they can be compared.</p>
        <div style={{ overflowX: 'auto' }}>
          <table data-testid="sources-table">
            <thead><tr><th>Source</th><th>Supplies</th><th>Status</th><th style={{ textAlign: 'right' }}>Hotels</th><th style={{ textAlign: 'right' }}>Attractions</th><th>Last fetch</th><th title="A sample of each supplier's quotes is asked again after every fetch">Quotes rechecked</th><th>Licence</th></tr></thead>
            <tbody>
              {status.sources.map((s) => {
                const r = lastRun(s.id);
                return (
                  <tr key={s.id}>
                    <td><span className="chip dot sup" style={{ background: `${s.color}22`, color: s.color }}>{s.name}</span></td>
                    <td className="small">{s.kind === 'pricing' ? 'Rooms and prices' : 'Content'}</td>
                    <td>{s.enabled
                      ? <span className="chip green"><Check size={11} /> Connected</span>
                      : <span className="chip amber" title={`Set ${s.needs.join(', ')} in the server's .env file`}><KeyRound size={11} /> Needs {s.needs.join(', ')}</span>}
                      {s.note && <div className="small dim" style={{ marginTop: 4 }}>{s.note}</div>}</td>
                    <td style={{ textAlign: 'right' }}>{fmt(total(s.id, 'hotel'))}</td>
                    <td style={{ textAlign: 'right' }}>{fmt(total(s.id, 'tour'))}</td>
                    <td className="small">{r ? (r.ok ? `OK · ${ago(r.at)}` : <span className="bad-text">Failed · {ago(r.at)}</span>) : '—'}</td>
                    <td className="small">{(() => { const k = status.rechecks.find((x) => x.source === s.id); return k ? `${k.ok - k.changed} of ${k.n} held` : s.kind === 'pricing' ? '—' : 'n/a'; })()}</td>
                    <td className="small"><a href={s.homepage} target="_blank" rel="noreferrer">{s.licence}</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h3>Fetch log</h3>
        <p className="sub">Every call to a source, newest first. When a fetch fails, the previous copy of that source is kept, so the catalogue never goes empty because one service is down.</p>
        <div className="scroll" style={{ maxHeight: 320 }}>
          <table>
            <thead><tr><th>When</th><th>City</th><th>Source</th><th>What</th><th style={{ textAlign: 'right' }}>Kept</th><th style={{ textAlign: 'right' }}>Skipped</th><th style={{ textAlign: 'right' }}>Time</th><th>Result</th></tr></thead>
            <tbody>
              {status.runs.map((r, i) => (
                <tr key={i}>
                  <td className="small">{ago(r.at)}</td><td className="small">{cityName(r.cityId)}</td>
                  <td className="small">{status.sources.find((s) => s.id === r.source)?.name || r.source}</td><td className="small">{KIND[r.kind]}</td>
                  <td style={{ textAlign: 'right' }}>{fmt(r.count)}</td>
                  <td style={{ textAlign: 'right' }} title="Listings with no coordinates or no name in Latin script, plus any beyond the per-source cap">{fmt(r.skipped + r.dropped)}</td>
                  <td style={{ textAlign: 'right' }} className="small">{(r.ms / 1000).toFixed(1)} s</td>
                  <td className="small">{r.ok ? <span className="best">OK</span> : <span className="bad-text" title={r.error}><AlertTriangle size={11} /> {r.error}</span>}</td>
                </tr>
              ))}
              {!status.runs.length && <tr><td colSpan={8} className="small dim">Nothing fetched yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

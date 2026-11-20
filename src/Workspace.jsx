import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BedDouble, Building2, Check, ChevronsUpDown, CloudOff, Database, FlaskConical, GitBranch, Globe2, LayoutDashboard, ListOrdered, Loader2, KeyRound, LogOut, Moon, Play, Plug, Radar as RadarIcon, Radio, Search, Settings, ShieldCheck, Sparkles, Ticket, UserCheck } from 'lucide-react';
import Ask from './pages/Ask';
import Live from './pages/Live';
import Routing from './pages/Routing';
import Radar from './pages/Radar';
import WhatIf from './pages/WhatIf';
import { runPipeline, resolveEntities, supplierScorecards, STAGES } from './engine/pipeline.js';
import { api, useAuth } from './auth';
import { ThemeToggle, useTheme } from './theme';
import Logo from './components/Logo';
import CommandPalette from './components/CommandPalette';
import { fmt } from './components/ui';
import Overview from './pages/Overview';
import Hotels from './pages/Hotels';
import Rooms from './pages/Rooms';
import Tours from './pages/Tours';
import Ranking from './pages/Ranking';
import Suppliers from './pages/Suppliers';
import Review from './pages/Review';
import Account from './pages/Account';
import Sources from './pages/Sources';

const PAGES = [
  { key: 'overview', group: 'Overview', label: 'Command Center', icon: LayoutDashboard, desc: 'The whole multi-supplier catalogue at a glance', el: Overview },
  { key: 'sources', label: 'Data Sources', icon: Plug, desc: 'The real feeds behind the catalogue: add a city, refresh it, see what each source returned', el: Sources },
  { key: 'hotels', group: 'Hotels', label: 'Hotel Resolution', icon: Building2, desc: 'Duplicate hotels merged, with the evidence behind every match', el: Hotels },
  { key: 'rooms', needsPrices: true, label: 'Room Mapping', icon: BedDouble, desc: 'One room catalogue and price comparison across suppliers', el: Rooms },
  { key: 'ranking', needsPrices: true, label: 'Hotel Ranking', icon: ListOrdered, desc: 'Listing order that balances price, quality and reliability, and learns from bookings', el: Ranking },
  { key: 'tours', group: 'Sightseeing', label: 'Attractions and Packages', icon: Ticket, desc: 'Same attraction, different package: matched, compared and ranked without losing the differences', el: Tours },
  { key: 'suppliers', group: 'Suppliers and price', label: 'Supplier Intel', icon: ShieldCheck, desc: 'Reliability, price wins and content quality for every supplier', el: Suppliers },
  { key: 'radar', needsPrices: true, label: 'Price Radar', icon: RadarIcon, desc: 'Supplier price errors caught before they reach a customer', el: Radar },
  { key: 'routing', needsPrices: true, label: 'Smart Routing', icon: GitBranch, desc: 'Send each booking to the supplier most likely to confirm it profitably, with automatic failover', el: Routing },
  { key: 'whatif', needsPrices: true, label: 'What-if Lab', icon: FlaskConical, desc: 'See what losing a supplier or a price change would do, before it happens', el: WhatIf },
  { key: 'review', group: 'Tools', label: 'Review Queue', icon: UserCheck, desc: 'Decide only the pairs the model is unsure about', el: Review },
  { key: 'ask', needsPrices: true, label: 'Ask Lumina', icon: Sparkles, desc: 'Search hotels and experiences across every supplier in plain English', el: Ask },
  { key: 'live', label: 'Live Feed', icon: Radio, desc: 'Watch supplier listings arrive and merge into single hotels', el: Live },
];
const ACCOUNT = { key: 'account', label: 'Account', desc: 'Your profile, password and data', el: Account };
const DEFAULTS = { config: { seed: 42, hotelsPerCity: 30, noise: 1, source: 'generated' }, threshold: 0.8, overrides: {} };
const SOURCES = [{ key: 'live', label: 'Live data', icon: Globe2 }, { key: 'generated', label: 'Simulation', icon: Database }];

/** Shown in place of a pricing page when the live catalogue has no supplier that sends rooms and rates. */
function NeedsPricing({ status, setPage }) {
  const pricing = (status?.sources || []).filter((x) => x.kind === 'pricing');
  return (
    <div className="card" data-testid="needs-pricing" style={{ maxWidth: 720 }}>
      <h3><KeyRound size={16} /> This page needs a pricing supplier</h3>
      <p className="sub" style={{ lineHeight: 1.65 }}>The live catalogue currently holds hotel and attraction content only. Rooms, rates, cancellation and payment terms come from a booking supplier's API, and none is connected yet, so there is nothing real to compare here. Lumina does not invent prices in live mode.</p>
      {pricing.length > 0 && <p className="sub" style={{ lineHeight: 1.65 }}>Supported: {pricing.map((x) => `${x.name} (${x.needs.join(', ')})`).join('; ')}. Put the keys in the server's <span className="mono">.env</span> file, restart, and refresh a city.</p>}
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn primary" onClick={() => setPage('sources')}><Plug size={14} /> Open Data Sources</button>
      </div>
      <p className="small dim" style={{ marginTop: 12 }}>To explore this page with generated suppliers and prices, switch the Data control above to Simulation.</p>
    </div>
  );
}

function Progress({ progress, running }) {
  return (
    <AnimatePresence>
      {running && (
        <motion.div className="progress-wrap" data-testid="progress" initial={{ opacity: 0, height: 0, marginBottom: 0 }} animate={{ opacity: 1, height: 'auto', marginBottom: 18 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }}>
          <div className="progress-head"><span className="row"><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> {progress.label}</span><span>{progress.pct}%</span></div>
          <div className="progress-track" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100}><motion.div className="progress-fill" animate={{ width: `${Math.max(4, progress.pct)}%` }} transition={{ ease: 'easeOut', duration: 0.35 }} /></div>
          <div className="stage-row">
            {STAGES.map((s, i) => (
              <span key={s.key} className={`stage ${i < progress.stage ? 'done' : i === progress.stage ? 'active' : ''}`}>
                {i < progress.stage ? <Check size={12} /> : <b>{i + 1}</b>} {s.label}
              </span>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Digits-only seed box. Keeps its own text so it can be emptied and retyped; the last valid number is restored on blur. */
function SeedInput({ value, onChange }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((t) => (Number(t) === value && t !== '' ? t : String(value))); }, [value]);
  return (
    <input className="num" type="text" inputMode="numeric" value={text} data-testid="seed"
      onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 9); setText(t); if (t) onChange(Number(t)); }}
      onBlur={() => setText(String(value))} />
  );
}

function UserMenu({ onNavigate }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);
  const initials = user.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <div className="user-card" ref={ref}>
      <AnimatePresence>
        {open && (
          <motion.div className="user-menu" role="menu" initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.16 }}>
            <button role="menuitem" onClick={() => { setOpen(false); onNavigate('account'); }}><Settings size={15} /> Account settings</button>
            <button role="menuitem" className="out" onClick={logout} data-testid="logout"><LogOut size={15} /> Sign out</button>
          </motion.div>
        )}
      </AnimatePresence>
      <button className="user-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} data-testid="user-menu">
        <span className="user-av">{initials}</span>
        <span className="who"><b>{user.name}</b><span>{user.email}</span></span>
        <ChevronsUpDown size={15} />
      </button>
    </div>
  );
}

export default function Workspace() {
  const { page } = useParams();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { toggle: toggleTheme } = useTheme();
  const setPage = useCallback((p) => navigate(`/app/${p}`), [navigate]);
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState(DEFAULTS.config);
  const [threshold, setThreshold] = useState(DEFAULTS.threshold);
  const [overrides, setOverrides] = useState({});
  const [catalogue, setCatalogue] = useState(undefined); // undefined = still loading, null = server has no live data
  const [feedStatus, setFeedStatus] = useState(null);
  const [run, setRun] = useState(null);
  const [running, setRunning] = useState(true);
  const [progress, setProgress] = useState({ stage: 0, pct: 0, label: 'Loading your workspace…' });
  const [saveState, setSaveState] = useState('idle');
  const [palette, setPalette] = useState(false);
  const lastSaved = useRef('');

  const loadCatalogue = useCallback(() => api('/feeds/catalogue').then((c) => (c?.records?.length ? c : null)).catch(() => null), []);
  const refreshFeeds = useCallback(() => api('/feeds/status').then(setFeedStatus).catch(() => {}), []);

  // 1 · Load this user's saved workspace and the live catalogue. Workspaces use live data whenever the server has some.
  useEffect(() => {
    let alive = true;
    refreshFeeds();
    Promise.all([api('/workspace').then(({ data }) => data).catch(() => null), loadCatalogue()]).then(([saved, cat]) => {
      if (!alive) return;
      const d = saved ? { ...saved, config: { ...DEFAULTS.config, ...saved.config } } : { ...DEFAULTS, config: { ...DEFAULTS.config, source: cat ? 'live' : 'generated' } };
      if (d.config.source === 'real') d.config = { ...d.config, source: cat ? 'live' : 'generated' };
      if (d.config.source === 'live' && !cat) d.config = { ...d.config, source: 'generated' };
      // Review decisions are keyed by listing IDs ("idA|idB"), so they carry over to a newer catalogue. Decisions saved
      // by older versions were keyed by position ("12-40") and cannot be mapped safely, so those are dropped.
      d.overrides = Object.fromEntries(Object.entries(d.overrides || {}).filter(([k]) => k.includes('|')));
      if (d.config.source === 'live' && d.config.catalogueVersion !== cat.version) d.config = { ...d.config, catalogueVersion: cat.version };
      if (d.config.source !== 'live') delete d.config.catalogueVersion;
      lastSaved.current = saved ? JSON.stringify(d) : '';
      setCatalogue(cat);
      setDraft(d.config); setThreshold(d.threshold); setOverrides(d.overrides || {}); setConfig(d.config);
    });
    return () => { alive = false; };
  }, [loadCatalogue, refreshFeeds]);

  // 2 · Run the pipeline whenever the configuration changes.
  useEffect(() => {
    if (!config) return;
    let alive = true;
    setRunning(true);
    runPipeline(config, (p) => alive && setProgress(p), null, catalogue).then((r) => { if (alive) { setRun(r); setTimeout(() => alive && setRunning(false), 400); } });
    return () => { alive = false; };
  }, [config, catalogue]);

  // While a fetch job is running, poll its progress; when it finishes, load the new catalogue and rerun on it.
  const fetching = (feedStatus?.jobs?.length || 0) > 0;
  const wasFetching = useRef(false);
  useEffect(() => {
    if (fetching) { wasFetching.current = true; const t = setInterval(refreshFeeds, 2500); return () => clearInterval(t); }
    if (!wasFetching.current) return undefined;
    wasFetching.current = false;
    let alive = true;
    loadCatalogue().then((cat) => {
      if (!alive) return;
      setCatalogue(cat);
      if (!cat) setOverrides({}); // a fresh live catalogue keeps the decisions: they point at listing IDs
      const next = cat ? { ...DEFAULTS.config, source: 'live', catalogueVersion: cat.version } : { ...DEFAULTS.config };
      setDraft(next); setConfig(next);
    });
    return () => { alive = false; };
  }, [fetching, loadCatalogue, refreshFeeds]);

  // 3 · Autosave settings and review decisions to the account.
  useEffect(() => {
    if (!config) return;
    const payload = JSON.stringify({ config, threshold, overrides });
    if (payload === lastSaved.current) return;
    setSaveState('saving');
    const t = setTimeout(() => {
      api('/workspace', { method: 'PUT', body: { data: JSON.parse(payload) } })
        .then(() => { lastSaved.current = payload; setSaveState('saved'); })
        .catch(() => setSaveState('error'));
    }, 700);
    return () => clearTimeout(t);
  }, [config, threshold, overrides]);

  // On small screens the nav is a horizontal strip: keep the current page's tab in view.
  useEffect(() => { document.querySelector('.nav-btn.active')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [page]);

  // Ctrl/⌘+K opens the command palette.
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((o) => !o); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(config);
  const apply = useCallback((raw) => {
    const { catalogueVersion: _v, ...rest } = raw;
    const next = raw.source === 'live' && catalogue ? { ...rest, catalogueVersion: catalogue.version } : { ...rest, source: raw.source === 'live' ? 'generated' : raw.source };
    // Live listing IDs are stable across runs; generated listings are rebuilt per seed, so their IDs can repeat for other hotels.
    if (JSON.stringify(next) !== JSON.stringify(config) && !(next.source === 'live' && config?.source === 'live')) setOverrides({});
    setDraft(next); setConfig({ ...next });
  }, [config, catalogue]);
  // A run is shown only while it belongs to the current settings; during a switch the progress bar stands in.
  const resolved = useMemo(() => (run && run.config === config ? resolveEntities(run, threshold, overrides) : null), [run, config, threshold, overrides]);
  const scorecards = useMemo(() => (run && resolved ? supplierScorecards(run, resolved.entities) : null), [run, resolved]);
  const commands = useMemo(() => [
    ...PAGES.map((p) => ({ id: p.key, label: p.label, hint: 'Page', icon: p.icon, run: () => setPage(p.key) })),
    { id: 'run', label: 'Run pipeline again', hint: 'Action', icon: Play, run: () => config && apply(draft) },
    { id: 'seed', label: 'Run with a random seed', hint: 'Action', icon: Play, run: () => config && apply({ ...draft, seed: Math.floor(Math.random() * 900000) + 1000 }) },
    ...(catalogue ? SOURCES.map((s) => ({ id: `src-${s.key}`, label: `Use ${s.label.toLowerCase()}`, hint: 'Data source', icon: s.icon, run: () => config && apply({ ...draft, source: s.key }) })) : []),
    { id: 'theme', label: 'Switch light / dark theme', hint: 'Appearance', icon: Moon, run: toggleTheme },
    { id: 'account', label: 'Account settings', hint: 'Page', icon: Settings, run: () => setPage('account') },
    { id: 'logout', label: 'Sign out', hint: 'Account', icon: LogOut, run: logout },
  ], [setPage, apply, draft, config, catalogue, toggleTheme, logout]);

  const hasOffers = useMemo(() => !!run && run.records.some((r) => r.offers.length), [run]);
  const current = page === 'account' ? ACCOUNT : PAGES.find((p) => p.key === page);
  if (!current) return <Navigate to="/app/overview" replace />;
  const Page = current.el;
  const isAccount = page === 'account';
  const reviewed = Object.keys(overrides).length;
  const feed = { status: feedStatus, refresh: refreshFeeds, catalogue };
  const ctx = { run, resolved, scorecards, threshold, setThreshold, overrides, setOverrides, setPage, feed };
  const isLive = !!run?.live;
  const blocked = isLive && current.needsPrices && !hasOffers;

  return (
    <div className="app">
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <aside className="sidebar">
        <Logo to="/" />
        <button className="palette-btn" onClick={() => setPalette(true)} data-testid="palette-open"><Search size={14} /> Search or jump to… <span className="kbd">Ctrl K</span></button>
        <div className="nav-scroll">
        {PAGES.map((p) => (
          <Fragment key={p.key}>
          {p.group && <div className="nav-label">{p.group}</div>}
          <button className={`nav-btn ${page === p.key ? 'active' : ''}`} onClick={() => setPage(p.key)} data-testid={`nav-${p.key}`} aria-current={page === p.key ? 'page' : undefined}>
            {page === p.key && <motion.div layoutId="navpill" className="nav-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <p.icon size={17} /> {p.label}
            {p.key === 'review' && reviewed > 0 && <span className="count">{reviewed}</span>}
            {p.key === 'radar' && resolved?.anomalies.length > 0 && <span className="count">{resolved.anomalies.length}</span>}
          </button>
          </Fragment>
        ))}
        </div>
        <div className="side-tools"><ThemeToggle label /></div>
        <UserMenu onNavigate={setPage} />
      </aside>

      <main className="main">
        <div className="topbar">
          <motion.div key={current.key} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}><h2>{current.label}</h2><p>{current.desc}</p></motion.div>
          {!isAccount && (
            <div className="controls">
              <div className="ctrl">Data
                <div className="seg" data-testid="source">
                  {SOURCES.map((s) => (
                    <button key={s.key} className={draft.source === s.key ? 'on' : ''} disabled={s.key === 'live' && !catalogue} title={s.key === 'live' && !catalogue ? 'Add a city on the Data Sources page first' : undefined} onClick={() => apply({ ...draft, source: s.key })} data-testid={`source-${s.key}`}>
                      {draft.source === s.key && <motion.span layoutId="segpill" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}{s.label}
                    </button>
                  ))}
                </div>
              </div>
              {draft.source !== 'live' && <><label className="ctrl">Seed<SeedInput value={draft.seed} onChange={(seed) => setDraft({ ...draft, seed })} /></label>
              <label className="ctrl">Hotels / city · {draft.hotelsPerCity}<input type="range" min="10" max="60" value={draft.hotelsPerCity} onChange={(e) => setDraft({ ...draft, hotelsPerCity: Number(e.target.value) })} /></label>
              <label className="ctrl">Feed noise · {draft.noise.toFixed(1)}×<input type="range" min="0.2" max="2.5" step="0.1" value={draft.noise} onChange={(e) => setDraft({ ...draft, noise: Number(e.target.value) })} /></label></>}
              <span className="saved" data-testid="save-state" data-state={saveState}>
                {saveState === 'saving' && <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving</>}
                {saveState === 'saved' && <><Check size={13} color="#10b981" /> Saved</>}
                {saveState === 'error' && <><CloudOff size={13} color="#f43f5e" /> Not saved</>}
              </span>
              <button className={`btn ${dirty ? 'accent' : 'primary'}`} disabled={running} onClick={() => apply(draft)} data-testid="run"><Play size={14} /> {dirty ? 'Run with new settings' : 'Run again'}</button>
            </div>
          )}
        </div>
        {!isAccount && <Progress progress={progress} running={running} />}
        {!isAccount && run && !running && (
          <motion.div className="source-note" data-testid="source-note" data-source={isLive ? 'live' : 'simulation'} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
            {isLive ? <Globe2 size={15} color="#22d3ee" /> : <Database size={15} color="#f59e0b" />}
            {isLive
              ? <span><b>Live data.</b> {fmt(run.records.length)} hotel listings and {fmt(run.world.tourRecords.length)} attraction listings from {catalogue?.suppliers.map((x) => x.name).join(', ')} across {catalogue?.cities.length} {catalogue?.cities.length === 1 ? 'city' : 'cities'}. Nothing here is generated. <a href="/app/sources" onClick={(e) => { e.preventDefault(); setPage('sources'); }}>Manage sources</a></span>
              : <span><b>Simulation.</b> Suppliers, listings, prices and bookings are generated to stress-test the engine. {catalogue ? 'Switch Data to Live data for real listings.' : <>No live data yet: <a href="/app/sources" onClick={(e) => { e.preventDefault(); setPage('sources'); }}>add a city</a> to fetch real listings.</>}</span>}
          </motion.div>
        )}
        {isAccount ? <Account /> : run && resolved && run.config === config && (
          <AnimatePresence mode="wait">
            <motion.div key={page + JSON.stringify(run.config)} data-testid={`page-${page}`} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: 0.32 }}>
              {blocked ? <NeedsPricing status={feedStatus} setPage={setPage} /> : <Page {...ctx} />}
            </motion.div>
          </AnimatePresence>
        )}
      </main>
    </div>
  );
}

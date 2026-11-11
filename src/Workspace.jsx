import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BedDouble, Building2, Check, ChevronsUpDown, CloudOff, Database, FlaskConical, GitBranch, Globe2, LayoutDashboard, ListOrdered, Loader2, LogOut, Moon, Play, Radar as RadarIcon, Radio, Search, Settings, ShieldCheck, Sparkles, Ticket, UserCheck } from 'lucide-react';
import Ask from './pages/Ask';
import Live from './pages/Live';
import Routing from './pages/Routing';
import Radar from './pages/Radar';
import WhatIf from './pages/WhatIf';
import { runPipeline, resolveEntities, supplierScorecards, STAGES } from './engine/pipeline.js';
import { api, useAuth } from './auth';
import { loadRealHotels } from './liveRun';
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

const PAGES = [
  { key: 'overview', group: 'Catalogue', label: 'Command Center', icon: LayoutDashboard, desc: 'The whole multi-supplier catalogue at a glance', el: Overview },
  { key: 'ask', label: 'Ask Lumina', icon: Sparkles, desc: 'Search hotels and experiences across every supplier in plain English', el: Ask },
  { key: 'live', label: 'Live Feed', icon: Radio, desc: 'Watch supplier listings arrive and merge into single hotels', el: Live },
  { key: 'hotels', label: 'Hotel Resolution', icon: Building2, desc: 'Duplicate hotels merged, with the evidence behind every match', el: Hotels },
  { key: 'rooms', label: 'Room Mapping', icon: BedDouble, desc: 'One room catalogue and price comparison across suppliers', el: Rooms },
  { key: 'tours', label: 'Sightseeing', icon: Ticket, desc: 'Same attraction, different package: matched, compared and ranked without losing the differences', el: Tours },
  { key: 'review', label: 'Review Queue', icon: UserCheck, desc: 'Decide only the pairs the model is unsure about', el: Review },
  { key: 'ranking', group: 'Optimise', label: 'Ranking Studio', icon: ListOrdered, desc: 'Listing order that balances price, quality and reliability, and learns from bookings', el: Ranking },
  { key: 'routing', label: 'Smart Routing', icon: GitBranch, desc: 'Send each booking to the supplier most likely to confirm it profitably, with automatic failover', el: Routing },
  { key: 'radar', label: 'Price Radar', icon: RadarIcon, desc: 'Supplier price errors caught before they reach a customer', el: Radar },
  { key: 'whatif', label: 'What-if Lab', icon: FlaskConical, desc: 'See what losing a supplier or a price change would do, before it happens', el: WhatIf },
  { key: 'suppliers', label: 'Supplier Intel', icon: ShieldCheck, desc: 'Reliability, price wins and content quality for every supplier', el: Suppliers },
];
const ACCOUNT = { key: 'account', label: 'Account', desc: 'Your profile, password and data', el: Account };
const DEFAULTS = { config: { seed: 42, hotelsPerCity: 30, noise: 1, source: 'generated' }, threshold: 0.8, overrides: {} };
const SOURCES = [{ key: 'real', label: 'Real hotels', icon: Globe2 }, { key: 'generated', label: 'Generated', icon: Database }];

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
  const [real, setReal] = useState(undefined); // undefined = still loading, null = not available
  const [run, setRun] = useState(null);
  const [running, setRunning] = useState(true);
  const [progress, setProgress] = useState({ stage: 0, pct: 0, label: 'Loading your workspace…' });
  const [saveState, setSaveState] = useState('idle');
  const [palette, setPalette] = useState(false);
  const lastSaved = useRef('');

  // 1 · Load this user's saved workspace and the real-hotel dataset. New workspaces start on real hotels when available.
  useEffect(() => {
    let alive = true;
    Promise.all([api('/workspace').then(({ data }) => data).catch(() => null), loadRealHotels()]).then(([saved, realData]) => {
      if (!alive) return;
      const d = saved ? { ...saved, config: { ...DEFAULTS.config, ...saved.config } } : { ...DEFAULTS, config: { ...DEFAULTS.config, source: realData ? 'real' : 'generated' } };
      if (!realData) d.config = { ...d.config, source: 'generated' };
      lastSaved.current = saved ? JSON.stringify(d) : '';
      setReal(realData);
      setDraft(d.config); setThreshold(d.threshold); setOverrides(d.overrides || {}); setConfig(d.config);
    });
    return () => { alive = false; };
  }, []);

  // 2 · Run the pipeline whenever the configuration changes.
  useEffect(() => {
    if (!config) return;
    let alive = true;
    setRunning(true);
    runPipeline(config, (p) => alive && setProgress(p), real?.cities).then((r) => { if (alive) { setRun(r); setTimeout(() => alive && setRunning(false), 400); } });
    return () => { alive = false; };
  }, [config, real]);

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
  const apply = useCallback((next) => { if (JSON.stringify(next) !== JSON.stringify(config)) setOverrides({}); setDraft(next); setConfig({ ...next }); }, [config]);
  const resolved = useMemo(() => (run ? resolveEntities(run, threshold, overrides) : null), [run, threshold, overrides]);
  const scorecards = useMemo(() => (run && resolved ? supplierScorecards(run, resolved.entities) : null), [run, resolved]);
  const commands = useMemo(() => [
    ...PAGES.map((p) => ({ id: p.key, label: p.label, hint: 'Page', icon: p.icon, run: () => setPage(p.key) })),
    { id: 'run', label: 'Run pipeline again', hint: 'Action', icon: Play, run: () => config && apply(draft) },
    { id: 'seed', label: 'Run with a random seed', hint: 'Action', icon: Play, run: () => config && apply({ ...draft, seed: Math.floor(Math.random() * 900000) + 1000 }) },
    ...(real ? SOURCES.map((s) => ({ id: `src-${s.key}`, label: `Use ${s.label.toLowerCase()}`, hint: 'Data source', icon: s.icon, run: () => config && apply({ ...draft, source: s.key }) })) : []),
    { id: 'theme', label: 'Switch light / dark theme', hint: 'Appearance', icon: Moon, run: toggleTheme },
    { id: 'account', label: 'Account settings', hint: 'Page', icon: Settings, run: () => setPage('account') },
    { id: 'logout', label: 'Sign out', hint: 'Account', icon: LogOut, run: logout },
  ], [setPage, apply, draft, config, real, toggleTheme, logout]);

  const current = page === 'account' ? ACCOUNT : PAGES.find((p) => p.key === page);
  if (!current) return <Navigate to="/app/overview" replace />;
  const Page = current.el;
  const isAccount = page === 'account';
  const reviewed = Object.keys(overrides).length;
  const ctx = { run, resolved, scorecards, threshold, setThreshold, overrides, setOverrides, setPage };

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
                    <button key={s.key} className={draft.source === s.key ? 'on' : ''} disabled={s.key === 'real' && !real} title={s.key === 'real' && !real ? 'Run tools/scrape_hotels.py to collect real hotels' : undefined} onClick={() => setDraft({ ...draft, source: s.key })} data-testid={`source-${s.key}`}>
                      {draft.source === s.key && <motion.span layoutId="segpill" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}{s.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="ctrl">Seed<SeedInput value={draft.seed} onChange={(seed) => setDraft({ ...draft, seed })} /></label>
              <label className="ctrl">Hotels / city · {draft.hotelsPerCity}<input type="range" min="10" max="60" value={draft.hotelsPerCity} onChange={(e) => setDraft({ ...draft, hotelsPerCity: Number(e.target.value) })} /></label>
              <label className="ctrl">Feed noise · {draft.noise.toFixed(1)}×<input type="range" min="0.2" max="2.5" step="0.1" value={draft.noise} onChange={(e) => setDraft({ ...draft, noise: Number(e.target.value) })} /></label>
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
        {!isAccount && run?.world.realCount > 0 && (
          <motion.div className="source-note" data-testid="source-note" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
            <Globe2 size={15} color="#22d3ee" />
            <span><b>{fmt(run.world.realCount)} real hotels</b> from <a href={real?.sourceUrl} target="_blank" rel="noreferrer">Wikivoyage</a> ({real?.license}), collected with Scrapling. Names, addresses, coordinates and phones are real; star ratings, rooms, prices and the five supplier feeds are simulated around them.</span>
          </motion.div>
        )}
        {isAccount ? <Account /> : run && resolved && (
          <AnimatePresence mode="wait">
            <motion.div key={page + JSON.stringify(run.config)} data-testid={`page-${page}`} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: 0.32 }}>
              <Page {...ctx} />
            </motion.div>
          </AnimatePresence>
        )}
      </main>
    </div>
  );
}

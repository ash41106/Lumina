import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, BedDouble, Building2, Fingerprint, ListOrdered, RefreshCw, ShieldCheck, Star, Ticket, TrendingDown } from 'lucide-react';
import Logo from '../components/Logo';
import { Counter, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator.js';
import { useAuth } from '../auth';
import { useLiveRun } from '../liveRun';

const reveal = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-80px' }, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } };

const FEATURES = [
  { icon: Building2, color: '#5b5bf6', title: 'Hotel matching that teaches itself', text: 'Learns how much name, distance, address, phone and star rating should count from your own feeds. No labelled training data, no hand-tuned rules.' },
  { icon: BedDouble, color: '#06b6d4', title: 'Every room name, one catalogue', text: '“DLX KG SV BB” and “Deluxe Room, 1 King Bed, Sea View” become the same room, so prices from every supplier line up side by side.' },
  { icon: Ticket, color: '#ec4899', title: 'Tours matched, differences kept', text: 'Groups the same attraction across suppliers but keeps packages apart when transfers, meals, ticket type or guide differ.' },
  { icon: Fingerprint, color: '#8b5cf6', title: 'Every match explained', text: 'See exactly which fields pushed two listings together or apart. Your team reviews only the handful the model is unsure about.' },
  { icon: ListOrdered, color: '#f59e0b', title: 'Ranking that learns from bookings', text: 'Picks the best offer per hotel on price, flexibility and supplier reliability, then learns ranking weights from what travellers book.' },
  { icon: ShieldCheck, color: '#10b981', title: 'Supplier scorecards', text: 'Booking reliability with honest uncertainty ranges, price win rate, content quality and location accuracy for every supplier.' },
];
const STEPS = [
  { title: 'Ingest', text: 'Pull every supplier feed as it is: typos, abbreviations, missing fields and all.' },
  { title: 'Resolve', text: 'Find the listings that are the same hotel, room or tour, and merge them into one master record.' },
  { title: 'Compare', text: 'Line up every supplier’s price and terms for the same product and flag the gaps.' },
  { title: 'Rank', text: 'Show travellers the most relevant hotels first, each with its best available offer.' },
];

function MergeDemo({ live }) {
  const { run, resolved } = live;
  const clusters = useMemo(() => resolved.entities.filter((e) => e.suppliers.length >= 3 && e.leadOffers.length >= 2).slice(0, 12), [resolved]);
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); const t = setInterval(() => setIdx((i) => i + 1), 4600); return () => clearInterval(t); }, [resolved]);
  if (!clusters.length) return null;
  const e = clusters[idx % clusters.length];
  const rows = [...new Map(e.ids.map((i) => [run.records[i].supplier, run.records[i]])).values()].slice(0, 4);
  const prices = e.leadOffers.map((o) => o.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const priceOf = (sup) => e.leadOffers.find((o) => o.supplier === sup)?.price;
  return (
    <div className="demo">
      <div className="demo-card">
        <div className="demo-head"><span className="live-dot" /> Running live in your browser <span className="mono">seed {live.seed}</span></div>
        <AnimatePresence mode="wait">
          <motion.div key={e.id + live.seed} exit={{ opacity: 0, y: -8, transition: { duration: 0.25 } }}>
            {rows.map((r, k) => (
              <motion.div key={r.id} className="raw-row" initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: k * 0.12, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
                <SupplierChip id={r.supplier} />
                <span className="nm" title={r.name}>{r.name}</span>
                <span className="pr">{priceOf(r.supplier) ? `$${fmt(priceOf(r.supplier))}` : '—'}</span>
              </motion.div>
            ))}
            <motion.div className="merge-line" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: rows.length * 0.12 + 0.2 }}>{e.ids.length} listings → 1 hotel</motion.div>
            <motion.div className="golden" initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: rows.length * 0.12 + 0.4, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
              <span className="pill-dark"><Star size={11} /> {e.golden.stars ?? '—'}-star · {e.golden.city}</span>
              <h4>{e.golden.name}</h4>
              <div className="meta">{e.golden.images.length} photos and {e.golden.amenities.length} amenities merged from {e.suppliers.length} suppliers</div>
              <div className="foot">
                <div><div className="meta">Best price tonight</div><div className="price">${fmt(min)}</div></div>
                {max > min && <span className="pill-dark save"><TrendingDown size={12} /> {pct((max - min) / max, 0)} below the priciest supplier</span>}
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const { live, busy, rerun } = useLiveRun();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const on = () => setScrolled(window.scrollY > 8); on(); window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, []);
  const cta = user ? { to: '/app/overview', label: 'Open workspace' } : { to: '/signup', label: 'Create free workspace' };
  const m = live?.resolved.metrics;
  const variants = live ? live.run.tours.attractions.reduce((a, x) => a + x.variants.length, 0) : 0;

  return (
    <div className="lp">
      <div className="lp-bg" />
      <header className={`lp-nav ${scrolled ? 'scrolled' : ''}`}>
        <div className="container">
          <Logo />
          <nav className="lp-links"><a href="#product">Product</a><a href="#how">How it works</a><a href="#proof">Live proof</a></nav>
          <div className="right">
            {!user && <Link to="/login" className="btn ghost hide-sm">Sign in</Link>}
            <Link to={cta.to} className="btn primary">{user ? cta.label : 'Get started'} <ArrowRight size={15} /></Link>
          </div>
        </div>
      </header>

      <main>
        <section className="container lp-hero">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
            <span className="eyebrow"><b>New</b> Multi-supplier intelligence for travel platforms</span>
            <h1 className="lp-h1">Every supplier.<br />One <span className="serif grad-text">clean</span> catalogue.</h1>
            <p className="lp-sub">Lumina turns {SUPPLIERS.length} messy supplier feeds into a single catalogue of hotels and experiences: duplicates merged, rooms mapped, prices compared and results ranked by what travellers actually book.</p>
            <div className="lp-cta">
              <Link to={cta.to} className="btn primary lg" data-testid="hero-cta">{cta.label} <ArrowRight size={17} /></Link>
              <a href="#proof" className="btn lg">See the live proof</a>
            </div>
            <div className="lp-note"><span className="live-dot" /> The numbers below were computed in your browser a moment ago, on freshly generated supplier feeds.</div>
            <div className="lp-stats" data-testid="hero-stats">
              <div><b>{live ? <Counter value={live.run.records.length} /> : '—'}</b><span>supplier listings read</span></div>
              <div><b>{live ? <Counter value={live.resolved.entities.length} /> : '—'}</b><span>unique hotels found</span></div>
              <div><b>{live ? <Counter value={m.f1 * 100} decimals={1} suffix="%" /> : '—'}</b><span>match accuracy (F1)</span></div>
              <div><b>{live ? <Counter value={live.run.ms} suffix=" ms" /> : '—'}</b><span>end to end</span></div>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 30, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}>
            {live ? <MergeDemo live={live} /> : <div className="demo"><div className="demo-card" /></div>}
          </motion.div>
        </section>

        <section className="container lp-section" id="product">
          <motion.div {...reveal}>
            <div className="lp-kicker">Product</div>
            <h2 className="lp-h2">One hotel shouldn’t appear five times at five prices.</h2>
            <p className="lp-lead">Each supplier describes the same hotel, room and tour differently. Lumina works out what is really the same, keeps what is really different, and gives your listing page one honest answer.</p>
          </motion.div>
          <div className="lp-grid">
            {FEATURES.map((f, i) => (
              <motion.div key={f.title} className="feature" {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.08 }}>
                <div className="ic" style={{ background: `${f.color}16`, color: f.color }}><f.icon size={20} /></div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section className="container lp-section tight" id="how">
          <motion.div {...reveal}>
            <div className="lp-kicker">How it works</div>
            <h2 className="lp-h2">From raw feeds to a ranked listing page in four steps.</h2>
          </motion.div>
          <motion.div className="steps" {...reveal}>
            {STEPS.map((s, i) => <div className="step-card" key={s.title}><div className="num">{String(i + 1).padStart(2, '0')}</div><h3>{s.title}</h3><p>{s.text}</p></div>)}
          </motion.div>
        </section>

        <section className="container lp-section tight" id="proof">
          <motion.div className="proof" {...reveal}>
            <div className="lp-kicker">Live proof</div>
            <h2 className="lp-h2">Don’t take our word for it. Run it again.</h2>
            <p className="lp-lead">Nothing on this page is a stored number. Each run generates a new set of supplier feeds from a random seed, resolves them with the same engine the workspace uses, and scores the result against the generator’s hidden answers.</p>
            <div className="proof-grid" data-testid="proof-grid">
              <div className="proof-cell"><b>{live ? <Counter value={m.precision * 100} decimals={1} suffix="%" /> : '—'}</b><span>of merged hotel pairs are correct</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={m.recall * 100} decimals={1} suffix="%" /> : '—'}</b><span>of true duplicates found</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.run.records.length - live.resolved.entities.length} /> : '—'}</b><span>duplicate listings removed</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.avgSpread * 100} decimals={1} suffix="%" /> : '—'}</b><span>average price gap between suppliers for the same hotel</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.run.roomAcc.total} /> : '—'}</b><span>room offers mapped to a standard room</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={(1 - live.run.pairs.length / live.run.totalComparisonsNaive) * 100} decimals={1} suffix="%" /> : '—'}</b><span>of pair comparisons skipped safely</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.run.tourEval.prod.f1 * 100} decimals={1} suffix="%" /> : '—'}</b><span>tour package match accuracy (F1)</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={variants} /> : '—'}</b><span>distinct tour packages kept apart</span></div>
            </div>
            <div className="proof-foot">
              <button className="btn on-dark" onClick={rerun} disabled={busy} data-testid="rerun"><RefreshCw size={14} style={busy ? { animation: 'spin 1s linear infinite' } : undefined} /> Run again with a new seed</button>
              <span>Seed <span className="mono">{live?.seed ?? '…'}</span> · generated feeds, not real supplier data</span>
            </div>
          </motion.div>
        </section>

        <section className="band">
          <motion.div {...reveal}>
            <h2 className="lp-h2">See your whole supply in <span className="serif grad-text">one place</span>.</h2>
            <p className="lp-lead">Create a workspace, change the seed and the noise level, and watch every stage of the pipeline work.</p>
            <div className="lp-cta" style={{ justifyContent: 'center' }}>
              <Link to={cta.to} className="btn primary lg">{cta.label} <ArrowRight size={17} /></Link>
              {!user && <Link to="/login" className="btn lg">I already have an account</Link>}
            </div>
          </motion.div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="container">
          <Logo />
          <span>Multi-supplier optimisation for hotels and sightseeing.</span>
          <div className="right"><a href="#product">Product</a><a href="#how">How it works</a><a href="#proof">Live proof</a></div>
        </div>
      </footer>
    </div>
  );
}

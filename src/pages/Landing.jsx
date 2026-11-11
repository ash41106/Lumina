import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useMotionValue, useScroll, useSpring, useTransform } from 'framer-motion';
import { ArrowRight, BedDouble, Building2, Fingerprint, ListOrdered, RefreshCw, ShieldCheck, Star, Ticket, TrendingDown } from 'lucide-react';
import Logo from '../components/Logo';
import { Counter, Decode, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator.js';
import { parseRoom } from '../engine/rooms.js';
import { useAuth } from '../auth';
import { useLiveRun } from '../liveRun';
import { ThemeToggle } from '../theme';

const EASE = [0.16, 1, 0.3, 1];
const reveal = { initial: { opacity: 0, y: 34, filter: 'blur(8px)' }, whileInView: { opacity: 1, y: 0, filter: 'blur(0px)' }, viewport: { once: true, margin: '-70px' }, transition: { duration: 0.75, ease: EASE } };
const DECODE_WORDS = ['Deduplicate', 'Map rooms', 'Compare offers', 'Rank listings'];
const STEPS = [
  { title: 'Ingest', text: 'Pull every supplier feed as it is: typos, abbreviations, missing fields and all.' },
  { title: 'Resolve', text: 'Find the listings that are the same hotel, room or tour, and merge them into one master record.' },
  { title: 'Compare', text: 'Line up every supplier’s price and terms for the same product and flag the gaps.' },
  { title: 'Rank', text: 'Show travellers the most relevant hotels first, each with its best available offer.' },
];

/** Splits a headline into words that rise into place one after another. */
const Rise = ({ text, delay = 0, className = '' }) => text.split(' ').map((w, i) => (
  <span key={i} style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'bottom', paddingBottom: '0.08em' }}>
    <motion.span className={`word ${className}`} initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: delay + i * 0.07, ease: EASE }}>{w}&nbsp;</motion.span>
  </span>
));

function MergeDemo({ live }) {
  const { run, resolved } = live;
  const clusters = useMemo(() => resolved.entities.filter((e) => e.suppliers.length >= 3 && e.leadOffers.length >= 2).slice(0, 14), [resolved]);
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); const t = setInterval(() => setIdx((i) => i + 1), 4600); return () => clearInterval(t); }, [resolved]);
  // 3D tilt that follows the cursor
  const mx = useMotionValue(0), my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [7, -7]), { stiffness: 140, damping: 16 });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-9, 9]), { stiffness: 140, damping: 16 });
  const onMove = (e) => { const r = e.currentTarget.getBoundingClientRect(); mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5); };
  const onLeave = () => { mx.set(0); my.set(0); };
  if (!clusters.length) return null;
  const e = clusters[idx % clusters.length];
  const rows = [...new Map(e.ids.map((i) => [run.records[i].supplier, run.records[i]])).values()].slice(0, 4);
  const prices = e.leadOffers.map((o) => o.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const priceOf = (sup) => e.leadOffers.find((o) => o.supplier === sup)?.price;
  return (
    <div className="demo" onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="demo-glow" />
      <motion.div className="demo-card" style={{ rotateX: rx, rotateY: ry }}>
        <div className="scanline" />
        <div className="demo-head"><span className="live-dot" /> live · running in your browser <span className="tag">seed {live.seed}</span></div>
        <AnimatePresence mode="wait">
          <motion.div key={e.id + live.seed} exit={{ opacity: 0, y: -10, filter: 'blur(6px)', transition: { duration: 0.28 } }}>
            {rows.map((r, k) => (
              <motion.div key={r.id} className="raw-row" initial={{ opacity: 0, x: -26, filter: 'blur(6px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }} transition={{ delay: k * 0.12, duration: 0.5, ease: EASE }}>
                <SupplierChip id={r.supplier} />
                <span className="nm" title={r.name}>{r.name}</span>
                <span className="pr">{priceOf(r.supplier) ? `$${fmt(priceOf(r.supplier))}` : '—'}</span>
              </motion.div>
            ))}
            <motion.div className="merge-line" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: rows.length * 0.12 + 0.2 }}>{e.ids.length} listings → 1 hotel</motion.div>
            <motion.div className="golden" initial={{ opacity: 0, y: 20, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: rows.length * 0.12 + 0.4, duration: 0.6, ease: EASE }}>
              <span className="pill-dark"><Star size={11} /> {e.golden.stars ?? '—'}-star · {e.golden.city}</span>
              <h4>{e.golden.name}</h4>
              <div className="meta">{e.golden.images.length} photos and {e.golden.amenities.length} amenities merged from {e.suppliers.length} suppliers</div>
              <div className="foot">
                <div><div className="meta">Best price found</div><div className="price">${fmt(min)}</div></div>
                {max > min && <span className="pill-dark save"><TrendingDown size={12} /> {pct((max - min) / max, 0)} below the priciest supplier</span>}
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

/** Feature cards. The small samples are produced by the engine at render time, not typed in. */
function Features({ live }) {
  const sampleRoom = useMemo(() => {
    const raw = live?.run.records.flatMap((r) => r.offers).find((o) => /^[A-Z]{3} /.test(o.rawName))?.rawName;
    if (!raw) return null;
    const p = parseRoom(raw);
    return { raw, parsed: `${p.cls} · ${p.bed}${p.view !== 'None' ? ` · ${p.view} view` : ''} · ${p.board}` };
  }, [live]);
  const sampleTour = useMemo(() => live?.run.tours.attractions.find((a) => a.variants.length >= 2 && a.suppliers >= 3), [live]);
  const best = live && [...live.run.supplierHistory].sort((a, b) => b.mean - a.mean)[0];
  const items = [
    { icon: Building2, color: '#7c7cff', wide: true, title: 'Hotel matching that teaches itself', text: 'Learns how much name, distance, address, phone and star rating should count from your own feeds. No labelled training data, no hand-tuned rules.',
      sample: live && [`${fmt(live.run.pairs.length)} candidate pairs scored`, `${fmt(live.run.records.length)} listings → ${fmt(live.resolved.entities.length)} hotels`] },
    { icon: BedDouble, color: '#22d3ee', wide: true, title: 'Every room name, one catalogue', text: 'Each supplier names rooms its own way. Lumina parses them into class, bed, view and board so prices line up side by side.',
      sample: sampleRoom && [sampleRoom.raw, sampleRoom.parsed], arrow: true },
    { icon: Ticket, color: '#f472b6', title: 'Tours matched, differences kept', text: 'Groups the same attraction across suppliers, but keeps packages apart when transfers, meals, ticket type or guide differ.',
      sample: sampleTour && [`${sampleTour.name}: ${sampleTour.members.length} listings → ${sampleTour.variants.length} packages`] },
    { icon: Fingerprint, color: '#a78bfa', title: 'Every match explained', text: 'See which fields pushed two listings together or apart. Your team reviews only the handful the model is unsure about.',
      sample: live && [`${live.run.em.scored.filter((s) => s.prob > 0.05 && s.prob < 0.95).length} of ${fmt(live.run.em.scored.length)} pairs need a human`] },
    { icon: ListOrdered, color: '#fbbf24', title: 'Ranking that learns from bookings', text: 'Picks the best offer per hotel on price, flexibility and supplier reliability, then learns ranking weights from what travellers book.' },
    { icon: ShieldCheck, color: '#34d399', wide: true, title: 'Supplier scorecards', text: 'Booking reliability with honest uncertainty ranges, price win rate, content quality and location accuracy for every supplier.',
      sample: best && [`Most reliable this run: ${SUPPLIERS.find((s) => s.id === best.supplier).name} · ${pct(best.mean)} (${pct(best.lo)}–${pct(best.hi)})`] },
    { icon: TrendingDown, color: '#22d3ee', wide: true, title: 'Price gaps, found automatically', text: 'Once hotels and rooms are matched, the same product at different prices becomes obvious, and so does the cheapest reliable offer.',
      sample: live && [`Average gap between suppliers this run: ${pct(live.avgSpread)}`] },
  ];
  return (
    <div className="bento">
      {items.map((f, i) => (
        <motion.div key={f.title} className={`feature ${f.wide ? 'wide' : ''}`} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.08 }}>
          <div className="ic" style={{ background: `${f.color}1f`, color: f.color }}><f.icon size={21} /></div>
          <h3>{f.title}</h3>
          <p>{f.text}</p>
          {f.sample && <div className="sample">{f.sample.map((s, k) => <div key={k}>{f.arrow && k === 1 && <span className="arrow">→</span>}{s}</div>)}</div>}
        </motion.div>
      ))}
    </div>
  );
}

function Steps() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'start 35%'] });
  const scaleX = useSpring(scrollYProgress, { stiffness: 90, damping: 22 });
  return (
    <div className="steps" ref={ref}>
      <div className="steps-line"><motion.i style={{ scaleX }} /></div>
      {STEPS.map((s, i) => (
        <motion.div className="step-card" key={s.title} {...reveal} transition={{ ...reveal.transition, delay: i * 0.12 }}>
          <div className="num">{String(i + 1).padStart(2, '0')}</div><h3>{s.title}</h3><p>{s.text}</p>
        </motion.div>
      ))}
    </div>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const { live, busy, rerun } = useLiveRun();
  const [scrolled, setScrolled] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 26 });
  useEffect(() => { const on = () => setScrolled(window.scrollY > 8); on(); window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, []);
  const cta = user ? { to: '/app/overview', label: 'Open workspace' } : { to: '/signup', label: 'Create free workspace' };
  const m = live?.resolved.metrics;
  const variants = live ? live.run.tours.attractions.reduce((a, x) => a + x.variants.length, 0) : 0;
  const marquee = [...SUPPLIERS.map((s) => ({ t: s.name, c: s.color })), ...['Entity resolution', 'Room mapping', 'Inclusion-aware tours', 'Learning to rank', 'Bayesian reliability', 'Human in the loop'].map((t) => ({ t, c: '#7c7cff' }))];

  return (
    <div className="lp">
      <motion.div className="scroll-progress" style={{ scaleX: progress }} />
      <header className={`lp-nav ${scrolled ? 'scrolled' : ''}`}>
        <div className="container">
          <Logo />
          <nav className="lp-links"><a href="#product">Product</a><a href="#how">How it works</a><a href="#proof">Live proof</a></nav>
          <div className="right">
            <ThemeToggle />
            {!user && <Link to="/login" className="btn ghost hide-sm">Sign in</Link>}
            <Link to={cta.to} className="btn primary">{user ? cta.label : 'Get started'} <ArrowRight size={15} /></Link>
          </div>
        </div>
      </header>

      <main>
        <section className="container lp-hero">
          <div>
            <motion.span className="eyebrow" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}><b>LIVE</b> Multi-supplier intelligence for travel platforms</motion.span>
            <h1 className="lp-h1"><Rise text="Every supplier." /><br /><Rise text="One" delay={0.18} /><Rise text="clean" delay={0.25} className="grad-text" /><br /><Rise text="catalogue." delay={0.32} /></h1>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.5, ease: EASE }}>
              <Decode words={DECODE_WORDS} />
              <p className="lp-sub" style={{ marginTop: 14 }}>Lumina turns {SUPPLIERS.length} messy supplier feeds into a single catalogue of hotels and experiences: duplicates merged, rooms mapped, prices compared and results ranked by what travellers actually book.</p>
              <div className="lp-cta">
                <Link to={cta.to} className="btn primary lg" data-testid="hero-cta">{cta.label} <ArrowRight size={17} /></Link>
                <a href="#proof" className="btn lg">See the live proof</a>
              </div>
              <div className="lp-note"><span className="live-dot" /><span>{live?.real ? 'Hotel names and addresses are real (Wikivoyage, collected with Scrapling). Supplier feeds, prices and noise are simulated around them, and every number here was computed in your browser a moment ago.' : 'Every number here was computed in your browser a moment ago, on freshly generated supplier feeds.'}</span></div>
              <div className="lp-stats" data-testid="hero-stats">
                <div><b>{live ? <Counter value={live.run.records.length} /> : '—'}</b><span>listings read</span></div>
                <div><b>{live ? <Counter value={live.resolved.entities.length} /> : '—'}</b><span>hotels found</span></div>
                <div><b>{live ? <Counter value={m.f1 * 100} decimals={1} suffix="%" /> : '—'}</b><span>match F1</span></div>
                <div><b>{live ? <Counter value={live.run.ms} suffix=" ms" /> : '—'}</b><span>end to end</span></div>
              </div>
            </motion.div>
          </div>
          <motion.div initial={{ opacity: 0, y: 40, scale: 0.94, filter: 'blur(10px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} transition={{ duration: 1, delay: 0.3, ease: EASE }}>
            {live ? <MergeDemo live={live} /> : <div className="demo"><div className="demo-card"><div className="scanline" /></div></div>}
          </motion.div>
        </section>

        <div className="marquee" aria-hidden="true">
          <div className="marquee-track">{[...marquee, ...marquee].map((x, i) => <span key={i}><i style={{ color: x.c }} />{x.t}</span>)}</div>
        </div>

        <section className="container lp-section" id="product">
          <motion.div {...reveal}>
            <div className="lp-kicker">Product</div>
            <h2 className="lp-h2">One hotel shouldn’t appear five times at <span className="grad-text">five prices</span>.</h2>
            <p className="lp-lead">Each supplier describes the same hotel, room and tour differently. Lumina works out what is really the same, keeps what is really different, and gives your listing page one honest answer.</p>
          </motion.div>
          <Features live={live} />
        </section>

        <section className="container lp-section tight" id="how">
          <motion.div {...reveal}>
            <div className="lp-kicker">How it works</div>
            <h2 className="lp-h2">From raw feeds to a ranked listing page in four steps.</h2>
          </motion.div>
          <Steps />
        </section>

        <section className="container lp-section tight" id="proof">
          <motion.div className="proof" {...reveal}>
            <div className="lp-kicker">Live proof</div>
            <h2 className="lp-h2">Don’t take our word for it. Run it again.</h2>
            <p className="lp-lead">Nothing on this page is a stored number. Each run builds a new set of supplier feeds from a random seed, resolves them with the same engine the workspace uses, and scores the result against the hidden true answers.</p>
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
              <span>Seed <span className="mono">{live?.seed ?? '…'}</span> · {live?.real ? `${fmt(live.run.world.realCount)} real hotels, simulated supplier feeds` : 'generated feeds, not real supplier data'}</span>
            </div>
          </motion.div>
        </section>

        <section className="band">
          <motion.div {...reveal}>
            <h2 className="lp-h2">See your whole supply in <span className="grad-text">one place</span>.</h2>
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
          <span>Multi-supplier optimisation for hotels and sightseeing.{live?.real && <> Hotel listings © <a href="https://en.wikivoyage.org" target="_blank" rel="noreferrer">Wikivoyage</a> contributors, CC BY-SA.</>}</span>
          <div className="right"><a href="#product">Product</a><a href="#how">How it works</a><a href="#proof">Live proof</a></div>
        </div>
      </footer>
    </div>
  );
}

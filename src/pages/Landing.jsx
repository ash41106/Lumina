import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Minus, RefreshCw, ShieldCheck } from 'lucide-react';
import Logo from '../components/Logo';
import Coverage from '../components/Coverage';
import { Counter, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator.js';
import { offerUtility } from '../engine/ranking.js';
import { useAuth } from '../auth';
import { useCatalogueSummary, useLiveRun } from '../liveRun';
import { ThemeToggle } from '../theme';
import { EVIDENCE, EVIDENCE_ROWS, SNAPSHOT } from '../evidence';

const EASE = [0.16, 1, 0.3, 1];
const reveal = { initial: { opacity: 0, y: 22 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.6, ease: EASE } };
const STEPS = [
  { title: 'Ingest', text: 'Every supplier feed as it arrives: its own names, spellings, room codes, currencies and gaps.' },
  { title: 'Match', text: 'Listings that are the same hotel or attraction become one record. Unsure pairs go to a reviewer.' },
  { title: 'Map and enrich', text: 'Rooms and packages are read into standard parts. The best content and photos from each source are kept.' },
  { title: 'Compare', text: 'Offers for the same product line up on full price, cancellation, payment terms and supplier reliability.' },
  { title: 'Rank', text: 'The listing page shows the most relevant hotels and experiences first, each with its recommended offer and the reason.' },
];
const supplierName = (id) => SUPPLIERS.find((s) => s.id === id)?.name ?? id;
/** Why the cheapest offer lost to the recommended one, in the order the offer score weighs things. */
const skipReason = (cheap, best, rel) => {
  if (!cheap.refundable && best.refundable) return 'non-refundable';
  const rc = rel(cheap.supplier), rb = rel(best.supplier);
  if (rc != null && rb != null && rc < rb - 0.02) return `supplier confirms only ${pct(rc, 0)} of bookings`;
  if (cheap.refundable && best.freeCancelDays > cheap.freeCancelDays) return `free cancellation ends ${cheap.freeCancelDays} ${cheap.freeCancelDays === 1 ? 'day' : 'days'} before`;
  return `${cheap.payment.toLowerCase()} terms`;
};
const terms = (o) => (o.refundable ? `Free cancellation, ${o.freeCancelDays} ${o.freeCancelDays === 1 ? 'day' : 'days'} before` : 'Non-refundable');

/**
 * The problem in one picture: what a search page gets from suppliers today (the same hotel several times, under
 * different names and prices) and what Lumina puts on the listing page instead (one hotel, the recommended offer, why).
 */
function BeforeAfter({ live }) {
  const hotels = useMemo(() => {
    if (!live) return [];
    const { run, resolved } = live;
    return resolved.entities
      .filter((e) => e.suppliers.length >= 3 && e.leadOffers.filter((o) => o.available).length >= 3)
      .slice(0, 12)
      .map((e) => {
        const offers = e.leadOffers.filter((o) => o.available);
        const refPrice = Math.min(...offers.map((o) => o.price));
        const ranked = offers.map((o) => ({ o, u: offerUtility(o, { refPrice, reliability: run.reliability }) })).sort((a, b) => b.u - a.u);
        const best = ranked[0].o;
        const cheapest = [...offers].sort((a, b) => a.price - b.price)[0];
        const rows = [...new Map(e.ids.map((i) => [run.records[i].supplier, run.records[i]])).values()].slice(0, 4)
          .map((r) => ({ r, o: e.leadOffers.find((o) => o.supplier === r.supplier) }));
        const prices = offers.map((o) => o.price);
        return { e, best, cheapest, rows, spread: (Math.max(...prices) - Math.min(...prices)) / Math.max(...prices) };
      });
  }, [live]);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => setAt(0), [hotels]);
  useEffect(() => { if (paused || hotels.length < 2) return undefined; const t = setInterval(() => setAt((i) => i + 1), 6500); return () => clearInterval(t); }, [paused, hotels]);
  const n = hotels.length;
  const h = n ? hotels[((at % n) + n) % n] : null;
  const rel = (s) => live?.run.reliability[s];

  return (
    <div className="ba" data-testid="before-after" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="ba-panel ba-before">
        <div className="ba-label"><span>Supplier results today</span>{h && <span className="mono">{h.e.ids.length} listings</span>}</div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={h ? h.e.id : 'empty'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            {h ? h.rows.map(({ r, o }) => (
              <div className="ba-raw" key={r.id}>
                <SupplierChip id={r.supplier} />
                <span className="nm" title={r.name}>{r.name}</span>
                <span className="pr mono">{o ? `$${fmt(o.price)}` : '—'}</span>
              </div>
            )) : [0, 1, 2, 3].map((k) => <div className="ba-raw skeleton" key={k} />)}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="ba-arrow" aria-hidden="true"><span>Lumina</span></div>
      <div className="ba-panel ba-after">
        <div className="ba-label"><span>On the listing page</span>{h && <span className="mono">1 hotel</span>}</div>
        <AnimatePresence mode="wait" initial={false}>
          {h ? (
            <motion.div key={h.e.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
              <div className="ba-hotel">
                <div className="min0"><b title={h.e.golden.name}>{h.e.golden.name}</b><span>{h.e.golden.stars ? `${h.e.golden.stars}-star · ` : ''}{h.e.golden.city} · {h.e.suppliers.length} suppliers compared</span></div>
                <div className="ba-price"><b className="mono">${fmt(h.best.price)}</b><span>{supplierName(h.best.supplier)}</span></div>
              </div>
              <ul className="ba-why">
                <li><Check size={13} /> {terms(h.best)}</li>
                <li><Check size={13} /> {h.best.payment}{rel(h.best.supplier) != null && <> · supplier confirms {pct(rel(h.best.supplier), 0)} of bookings</>}</li>
                {h.cheapest.supplier !== h.best.supplier
                  ? <li className="alt"><Minus size={13} /> Lowest price ${fmt(h.cheapest.price)} from {supplierName(h.cheapest.supplier)} shown as the alternative: {skipReason(h.cheapest, h.best, rel)}</li>
                  : <li><Check size={13} /> Also the cheapest of {h.e.leadOffers.length} offers</li>}
                {h.spread >= 0.02 && <li><Check size={13} /> Prices for this hotel differ by {pct(h.spread, 0)} between suppliers</li>}
              </ul>
            </motion.div>
          ) : <motion.div key="empty" className="ba-hotel skeleton" />}
        </AnimatePresence>
      </div>
      <div className="ba-foot">
        <span>Real hotel names; supplier feeds and prices are simulated, so the answer is known. Seed <span className="mono">{live?.seed ?? '…'}</span>.</span>
        <div className="ba-pager">
          <button onClick={() => setAt((i) => i - 1)} disabled={n < 2} aria-label="Previous hotel"><ArrowLeft size={13} /></button>
          <button onClick={() => setAt((i) => i + 1)} disabled={n < 2} aria-label="Next hotel"><ArrowRight size={13} /></button>
        </div>
      </div>
    </div>
  );
}

function Steps() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'start 40%'] });
  const scaleX = useSpring(scrollYProgress, { stiffness: 90, damping: 22 });
  return (
    <div className="steps" ref={ref}>
      <div className="steps-line"><motion.i style={{ scaleX }} /></div>
      {STEPS.map((s, i) => (
        <motion.div className="step-card" key={s.title} {...reveal} transition={{ ...reveal.transition, delay: i * 0.08 }}>
          <div className="num">{String(i + 1).padStart(2, '0')}</div><h3>{s.title}</h3><p>{s.text}</p>
        </motion.div>
      ))}
    </div>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const { live, busy, rerun } = useLiveRun();
  const real = useCatalogueSummary();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const on = () => setScrolled(window.scrollY > 8); on(); window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, []);
  const cta = user ? { to: '/app/overview', label: 'Open workspace' } : { to: '/signup', label: 'Create free workspace' };
  const priced = !!real?.priced?.offers;
  const m = live?.resolved.metrics;
  const variants = live ? live.run.tours.attractions.reduce((a, x) => a + x.variants.length, 0) : 0;
  const headline = [
    { v: <Counter value={EVIDENCE.hotelMatch.f1 * 100} decimals={1} suffix="%" />, l: 'hotel match F1 across sources', s: 'hand-checked' },
    { v: <Counter value={EVIDENCE.attractionMatch.f1 * 100} decimals={1} suffix="%" />, l: 'attraction match F1', s: 'hand-checked' },
    { v: <Counter value={EVIDENCE.hotelRank.ndcg} decimals={3} />, l: 'hotel ranking NDCG@10', s: 'vs real page views' },
    { v: real ? <Counter value={real.listings + (real.attractions?.listings || 0)} /> : fmt(SNAPSHOT.hotelListings + SNAPSHOT.attractionListings), l: 'live listings matched', s: `${real ? real.cities.length : SNAPSHOT.cities} cities, ${real ? real.sources.filter((x) => x.listings).length : SNAPSHOT.sources} sources` },
  ];

  return (
    <div className="lp">
      <header className={`lp-nav flat ${scrolled ? 'scrolled' : ''}`}>
        <div className="container">
          <Logo />
          <nav className="lp-links"><a href="#problem">Problem</a><a href="#coverage">Coverage</a><a href="#how">How it works</a><a href="#evidence">Evidence</a></nav>
          <div className="right">
            <ThemeToggle />
            {!user && <Link to="/login" className="btn ghost hide-sm">Sign in</Link>}
            <Link to={cta.to} className="btn primary">{user ? cta.label : 'Get started'}</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="container pl-hero" id="problem">
          <motion.div className="pl-hero-text" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE }}>
            <span className="v-tag"><i />Multi Supplier Optimization · Hotels and Sightseeing</span>
            <h1>One product, many suppliers. <span>One right answer on the listing page.</span></h1>
            <p className="lp-lead">Lumina takes hotel and sightseeing inventory from many suppliers and turns it into one catalogue. Duplicates are merged, real differences are kept, the best bookable offer is chosen and the listing page is ranked. Every step has a measured number behind it.</p>
            <div className="lp-cta">
              <Link to={cta.to} className="btn primary lg" data-testid="hero-cta">{cta.label} <ArrowRight size={15} /></Link>
              <a href="#coverage" className="btn ghost lg">See the problem statement, line by line</a>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.12, ease: EASE }}>
            <BeforeAfter live={live} />
          </motion.div>
        </section>

        <section className="container">
          <motion.div className="pl-stats" data-testid="hero-stats" {...reveal}>
            {headline.map((x) => <div key={x.l}><b>{x.v}</b><span>{x.l}</span><small>{x.s}</small></div>)}
          </motion.div>
        </section>

        <section className="container lp-section" id="coverage">
          <motion.div className="pl-head" {...reveal}>
            <span className="v-tag"><i /><b>01</b> Coverage</span>
            <h2>Every line of the problem statement, and what backs it today.</h2>
            <p className="lp-lead">Green lines are measured on live data. Blue lines are measured on hand-written supplier text and switch to live as soon as a supplier with rates is connected. Amber lines are built and tested but wait on supplier keys or real bookings. Nothing amber is shown as if it were measured.</p>
          </motion.div>
          <motion.div {...reveal}><Coverage priced={priced} /></motion.div>
        </section>

        <section className="container lp-section tight" id="how">
          <motion.div className="pl-head" {...reveal}>
            <span className="v-tag"><i /><b>02</b> How it works</span>
            <h2>From raw supplier feeds to a ranked listing page.</h2>
          </motion.div>
          <Steps />
        </section>

        <section className="container lp-section tight" id="evidence">
          <motion.div className="pl-head" {...reveal}>
            <span className="v-tag"><i /><b>03</b> Evidence</span>
            <h2>Measured on {fmt(SNAPSHOT.hotelListings)} hotel and {fmt(SNAPSHOT.attractionListings)} attraction listings from {SNAPSHOT.cities} cities.</h2>
            <p className="lp-lead">The answer key is never shown to the matcher or the ranker. Where the reference itself is wrong, every disagreement was checked by hand and the verdicts are in the repository. Rerun any line with <span className="mono">npm run eval</span> or <span className="mono">npm run rank-eval</span>.</p>
          </motion.div>
          <motion.div className="ev" {...reveal} data-testid="evidence">
            {EVIDENCE_ROWS.map(([what, how, result, note]) => (
              <div className="ev-row" key={what}><b>{what}</b><span className="ev-how">{how}</span><span className="ev-res mono">{result}</span><span className="ev-note">{note}</span></div>
            ))}
          </motion.div>

          <motion.div className="proof" id="proof" {...reveal}>
            <div className="proof-top">
              <div>
                <h3><ShieldCheck size={17} /> Stress test, in your browser</h3>
                <p>Five simulated supplier feeds with typos, wrong pins, missing fields and bad prices, built from a random seed and scored against the hidden answer.</p>
              </div>
              <button className="btn on-dark" onClick={rerun} disabled={busy} data-testid="rerun"><RefreshCw size={14} style={busy ? { animation: 'spin 1s linear infinite' } : undefined} /> Run again with a new seed</button>
            </div>
            <div className="proof-grid" data-testid="proof-grid">
              <div className="proof-cell"><b>{live ? <Counter value={m.precision * 100} decimals={1} suffix="%" /> : '—'}</b><span>of merged hotel pairs correct</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={m.recall * 100} decimals={1} suffix="%" /> : '—'}</b><span>of true duplicates found</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.run.tourEval.prod.f1 * 100} decimals={1} suffix="%" /> : '—'}</b><span>tour package match F1, {fmt(variants)} packages kept apart</span></div>
              <div className="proof-cell"><b>{live ? <Counter value={live.resolved.anomalies?.length ?? 0} /> : '—'}</b><span>suspect prices held back</span></div>
            </div>
            <div className="proof-foot">Seed <span className="mono">{live?.seed ?? '…'}</span> · {live?.real ? `${fmt(live.run.world.realCount)} real hotel names, simulated supplier feeds` : 'generated feeds, not real supplier data'}</div>
          </motion.div>
        </section>

        <section className="container">
          <motion.div className="pl-band" {...reveal}>
            <div>
              <h2>Open the workspace on the live catalogue.</h2>
              <p>Merged hotels with the evidence for every match, attractions with their packages, the review queue, supplier scorecards and the listing order with its reasons.</p>
            </div>
            <div className="lp-cta">
              <Link to={cta.to} className="btn primary lg">{cta.label} <ArrowRight size={15} /></Link>
              {!user && <Link to="/login" className="btn ghost lg">Sign in</Link>}
            </div>
          </motion.div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="container">
          <Logo />
          <span>Multi-supplier optimisation for hotels and sightseeing. Live listings from OpenStreetMap, Wikidata, Wikivoyage, Overture Maps and Foursquare OS Places.</span>
          <div className="right"><a href="#coverage">Coverage</a><a href="#how">How it works</a><a href="#evidence">Evidence</a></div>
        </div>
      </footer>
    </div>
  );
}

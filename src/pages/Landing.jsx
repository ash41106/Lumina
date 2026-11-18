import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight, BedDouble, Building2, ChevronDown, Fingerprint, GitBranch, Layers, ListOrdered, RefreshCw, ShieldAlert, ShieldCheck, Star, Ticket, TrendingDown, Wallet } from 'lucide-react';
import Logo from '../components/Logo';
import { Counter, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator.js';
import { parseRoom } from '../engine/rooms.js';
import { useAuth } from '../auth';
import { useCatalogueSummary, useLiveRun } from '../liveRun';
import { ThemeToggle } from '../theme';

const EASE = [0.16, 1, 0.3, 1];
const reveal = { initial: { opacity: 0, y: 28 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-70px' }, transition: { duration: 0.7, ease: EASE } };
const STEPS = [
  { title: 'Ingest', text: 'Pull every supplier feed as it is: typos, abbreviations, missing fields and all.' },
  { title: 'Resolve', text: 'Find the listings that are the same hotel, room or tour, and merge them into one master record.' },
  { title: 'Compare', text: 'Line up every supplier’s price and terms for the same product and flag the gaps.' },
  { title: 'Rank', text: 'Show travellers the most relevant hotels first, each with its best available offer.' },
];
const photo = (city) => `/img/${String(city || 'hero').toLowerCase().replace(/[^a-z]/g, '')}.jpg`;
const supplierName = (id) => SUPPLIERS.find((s) => s.id === id)?.name ?? id;
const bestOffer = (e) => e.leadOffers.reduce((a, b) => (b.price < a.price ? b : a));
const priceGap = (e) => { const p = e.leadOffers.map((o) => o.price); const max = Math.max(...p); return max > 0 ? (max - Math.min(...p)) / max : 0; };
/** One hotel per city first, then the rest, so a row of cards shows different places. */
const spread = (list) => { const byCity = new Map(); for (const e of list) { const c = e.golden.city; if (!byCity.has(c)) byCity.set(c, []); byCity.get(c).push(e); } const out = []; for (let i = 0; out.length < list.length; i++) for (const g of byCity.values()) if (g[i]) out.push(g[i]); return out; };

const Tag = ({ children, n }) => <span className="v-tag"><i />{n && <b>{n}</b>}{children}</span>;

/** Three staggered photo cards, each a real merged hotel from the live run. */
function Showcase({ live }) {
  const hotels = useMemo(() => (live ? spread(live.resolved.entities.filter((e) => e.suppliers.length >= 3 && e.leadOffers.length >= 2)).slice(0, 12) : []), [live]);
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [live]);
  const n = hotels.length;
  const pick = (k) => hotels[((at + k) % n + n) % n];
  const lead = n ? pick(0) : null;
  return (
    <div className="v-show">
      <div className="v-show-cards">
        {[0, 1, 2].map((k) => {
          const e = n ? pick(k) : null;
          return (
            <div className={`v-photo p${k}`} key={k}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.img key={e ? e.id : k} src={photo(e?.golden.city ?? ['Bali', 'Istanbul', 'Goa'][k])} alt="" loading="lazy" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6, ease: EASE }} />
              </AnimatePresence>
              <span className="v-photo-label">{e ? e.golden.city : ' '}</span>
            </div>
          );
        })}
      </div>
      <div className="v-show-foot">
        <div className="v-show-cap">
          <b>{lead ? lead.golden.name : 'Loading live catalogue…'}</b>
          <span>{lead ? `${lead.ids.length} listings from ${lead.suppliers.length} suppliers, merged into one hotel` : ' '}</span>
        </div>
        <div className="v-pager">
          <button onClick={() => setAt((i) => i - 1)} disabled={!n} aria-label="Previous hotel"><ArrowLeft size={12} /> Prev</button>
          <button onClick={() => setAt((i) => i + 1)} disabled={!n} aria-label="Next hotel"><ArrowRight size={12} /> Next</button>
        </div>
      </div>
    </div>
  );
}

const ANY = { city: '', stars: '', price: '', sup: '' };

/** Filter bar + hotel cards over the unified catalogue the engine just built. */
function Destinations({ live, cta }) {
  const [draft, setDraft] = useState(ANY);
  const [filter, setFilter] = useState(ANY);
  useEffect(() => { setDraft(ANY); setFilter(ANY); }, [live?.seed]);
  const all = useMemo(() => (live ? live.resolved.entities.filter((e) => e.leadOffers.length >= 1) : []), [live]);
  const cities = useMemo(() => [...new Set(all.map((e) => e.golden.city))].sort(), [all]);
  const shown = useMemo(() => {
    const list = all.filter((e) => (!filter.city || e.golden.city === filter.city) && (!filter.stars || e.golden.stars === Number(filter.stars)) && (!filter.price || bestOffer(e).price <= Number(filter.price)) && (!filter.sup || e.suppliers.length >= Number(filter.sup)));
    list.sort((a, b) => b.suppliers.length - a.suppliers.length || priceGap(b) - priceGap(a));
    return { total: list.length, cards: spread(list).slice(0, 6) };
  }, [all, filter]);
  const set = (k) => (ev) => setDraft({ ...draft, [k]: ev.target.value });
  const Field = ({ label, k, children }) => (
    <label className="v-field"><b>{label}</b><span className="v-select"><select value={draft[k]} onChange={set(k)} data-testid={`filter-${k}`}>{children}</select><ChevronDown size={13} /></span></label>
  );
  return (
    <>
      <form className="v-filter" onSubmit={(ev) => { ev.preventDefault(); setFilter(draft); }}>
        <Field label="Destination" k="city"><option value="">Find a spot…</option>{cities.map((c) => <option key={c}>{c}</option>)}</Field>
        <Field label="Category" k="stars"><option value="">Select type</option>{[5, 4, 3, 2].map((s) => <option key={s} value={s}>{s}-star hotels</option>)}</Field>
        <Field label="Price" k="price"><option value="">Select budget</option>{[100, 200, 350, 600].map((p) => <option key={p} value={p}>Up to ${p} a night</option>)}</Field>
        <Field label="Suppliers" k="sup"><option value="">Any coverage</option>{[2, 3, 4].map((s) => <option key={s} value={s}>{s} or more suppliers</option>)}</Field>
        <button className="btn primary" type="submit" data-testid="discover">Discover</button>
      </form>
      <div className="v-count" data-testid="dest-count">{live ? `${fmt(shown.total)} unified ${shown.total === 1 ? 'hotel' : 'hotels'} match` : 'Building the catalogue…'}</div>
      <div className="v-cards" data-testid="dest-cards">
        {shown.cards.map((e, i) => {
          const best = bestOffer(e), gap = priceGap(e);
          return (
            <motion.article className="v-card" key={e.id} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: i * 0.05, ease: EASE }}>
              <header>
                <div><h3 title={e.golden.name}>{e.golden.name}</h3><span>{e.golden.city}</span></div>
                <span className="v-pill"><i /> {e.suppliers.length} {e.suppliers.length === 1 ? 'supplier' : 'suppliers'}</span>
              </header>
              <div className="v-card-img">
                <img src={photo(e.golden.city)} alt="" loading="lazy" style={{ objectPosition: `${20 + ((i * 37) % 60)}% 50%` }} />
                {gap >= 0.01 && <span className="v-badge">Save {pct(gap, 0)}</span>}
                <div className="v-card-meta">
                  <span><Wallet size={12} /> ${fmt(best.price)}</span>
                  <span><Star size={12} /> {e.golden.stars ?? '—'}-star</span>
                  <span><Layers size={12} /> {e.ids.length} merged</span>
                </div>
              </div>
              <footer>
                <div><span>Best offer</span><b>{supplierName(best.supplier)}</b></div>
                <div><span>Offers</span><b>{e.leadOffers.length} compared</b></div>
                <div><span>Price gap</span><b>{gap >= 0.01 ? pct(gap, 0) : 'None'}</b></div>
                <Link to={cta.to} className="v-open" aria-label={`Open ${e.golden.name} in the workspace`}><ArrowUpRight size={15} /></Link>
              </footer>
            </motion.article>
          );
        })}
      </div>
      {live && !shown.cards.length && <div className="v-empty">No hotels match these filters in this run. Loosen a filter and press Discover.</div>}
    </>
  );
}

function MergeDemo({ live }) {
  const { run, resolved } = live;
  const clusters = useMemo(() => resolved.entities.filter((e) => e.suppliers.length >= 3 && e.leadOffers.length >= 2).slice(0, 14), [resolved]);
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
        <div className="demo-head"><span className="live-dot" /> live · running in your browser <span className="tag">seed {live.seed}</span></div>
        <AnimatePresence mode="wait">
          <motion.div key={e.id + live.seed} exit={{ opacity: 0, y: -10, transition: { duration: 0.25 } }}>
            {rows.map((r, k) => (
              <motion.div key={r.id} className="raw-row" initial={{ opacity: 0, x: -22 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: k * 0.12, duration: 0.5, ease: EASE }}>
                <SupplierChip id={r.supplier} />
                <span className="nm" title={r.name}>{r.name}</span>
                <span className="pr">{priceOf(r.supplier) ? `$${fmt(priceOf(r.supplier))}` : '—'}</span>
              </motion.div>
            ))}
            <motion.div className="merge-line" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: rows.length * 0.12 + 0.2 }}>{e.ids.length} listings → 1 hotel</motion.div>
            <motion.div className="golden" style={{ backgroundImage: `linear-gradient(180deg, rgba(8,8,10,.55), rgba(8,8,10,.86)), url(${photo(e.golden.city)})` }} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: rows.length * 0.12 + 0.4, duration: 0.6, ease: EASE }}>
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
      </div>
    </div>
  );
}

/** Feature cards. The small samples are produced by the engine at render time, not typed in. */
function Features({ live }) {
  const sampleRoom = useMemo(() => {
    const raw = live?.run.records.flatMap((r) => r.offers).find((o) => /^[A-Z]{3} /.test(o.rawName))?.rawName;
    if (!raw) return null;
    const p = parseRoom(raw);
    return { raw, parsed: `${p.cls} · ${p.bed === 'Unspecified' ? 'bed not stated' : p.bed}${p.view !== 'None' ? ` · ${p.view} view` : ''} · ${p.board}` };
  }, [live]);
  const sampleTour = useMemo(() => live?.run.tours.attractions.find((a) => a.variants.length >= 2 && a.suppliers >= 3), [live]);
  const best = live && [...live.run.supplierHistory].sort((a, b) => b.mean - a.mean)[0];
  const items = [
    { icon: Building2, wide: true, title: 'Hotel matching that teaches itself', text: 'Learns how much name, distance, address, phone and star rating should count from your own feeds. No labelled training data, no hand-tuned rules.',
      sample: live && [`${fmt(live.run.pairs.length)} candidate pairs scored`, `${fmt(live.run.records.length)} listings → ${fmt(live.resolved.entities.length)} hotels`] },
    { icon: BedDouble, wide: true, title: 'Every room name, one catalogue', text: 'Each supplier names rooms its own way. Lumina parses them into class, bed, view and board so prices line up side by side.',
      sample: sampleRoom && [sampleRoom.raw, sampleRoom.parsed], arrow: true },
    { icon: Ticket, title: 'Tours matched, differences kept', text: 'Groups the same attraction across suppliers, but keeps packages apart when transfers, meals, ticket type or guide differ.',
      sample: sampleTour && [`${sampleTour.name}: ${sampleTour.members.length} listings → ${sampleTour.variants.length} packages`] },
    { icon: Fingerprint, title: 'Every match explained', text: 'See which fields pushed two listings together or apart. Your team reviews only the handful the model is unsure about.',
      sample: live && [`${fmt(live.run.em.uncertain)} of ${fmt(live.run.em.total)} pairs need a human`] },
    { icon: ListOrdered, title: 'Ranking that learns from bookings', text: 'Picks the best offer per hotel on price, flexibility and supplier reliability, then learns ranking weights from what travellers book.' },
    { icon: ShieldCheck, wide: true, title: 'Supplier scorecards', text: 'Booking reliability with honest uncertainty ranges, price win rate, content quality and location accuracy for every supplier.',
      sample: best && [`Most reliable this run: ${supplierName(best.supplier)} · ${pct(best.mean)} (${pct(best.lo)}–${pct(best.hi)})`] },
    { icon: TrendingDown, wide: true, title: 'Price gaps, found automatically', text: 'Once hotels and rooms are matched, the same product at different prices becomes obvious, and so does the cheapest reliable offer.',
      sample: live && [`Average gap between suppliers this run: ${pct(live.avgSpread)}`] },
    { icon: GitBranch, wide: true, title: 'Bookings routed to the supplier that will confirm', text: 'Each booking goes to the supplier with the best mix of margin and reliability, and moves to the next one automatically if it fails. Test losing a supplier before it happens.' },
    { icon: ShieldAlert, wide: true, title: 'Price errors stopped at the door', text: 'A slipped decimal point would win every comparison and then fail at booking. Lumina checks each price against the same room from other suppliers and holds back the impossible ones.',
      sample: live?.resolved.anomalies && [`${live.resolved.anomalies.length} suspicious prices held back this run`] },
  ];
  return (
    <div className="bento">
      {items.map((f, i) => (
        <motion.div key={f.title} className={`feature ${f.wide ? 'wide' : ''}`} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.08 }}>
          <div className="ic"><f.icon size={20} /></div>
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
  useEffect(() => { const on = () => setScrolled(window.scrollY > 40); on(); window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, []);
  const cta = user ? { to: '/app/overview', label: 'Open workspace' } : { to: '/signup', label: 'Create free workspace' };
  const m = live?.resolved.metrics;
  const variants = live ? live.run.tours.attractions.reduce((a, x) => a + x.variants.length, 0) : 0;
  const real = useCatalogueSummary();
  // The hero shows the real catalogue whenever the server has one. Otherwise it falls back to the small simulated run
  // below and says so, so a simulated score is never read as a real one.
  const stats = real ? [
    ['Listings read', <Counter key="l" value={real.listings} />, `from ${real.sources.filter((s) => s.listings).length} real sources, ${real.cities.length} cities`],
    ['Hotels found', <Counter key="h" value={real.hotels} />, `${fmt(real.duplicatesRemoved)} duplicate listings merged`],
    ['Match accuracy', real.accuracy && <Counter key="a" value={real.accuracy.f1 * 100} decimals={1} suffix="%" />, 'F1 vs Wikidata IDs the matcher never sees'],
    ['Whole catalogue', <Counter key="t" value={real.ms.total} suffix=" ms" />, 'matched on the server'],
  ] : [
    ['Listings read', live && <Counter value={live.run.records.length} />, `from ${SUPPLIERS.length} simulated supplier feeds`],
    ['Hotels found', live && <Counter value={live.resolved.entities.length} />, 'after merging duplicates'],
    ['Match accuracy', live && <Counter value={m.f1 * 100} decimals={1} suffix="%" />, 'F1 on simulated feeds'],
    ['End to end', live && <Counter value={live.run.ms} suffix=" ms" />, 'in your browser'],
  ];

  return (
    <div className="lp">
      <header className={`lp-nav ${scrolled ? 'scrolled' : ''}`}>
        <div className="container">
          <Logo />
          <nav className="lp-links"><a href="#value">About</a><a href="#destinations">Destinations</a><a href="#product">Product</a><a href="#how">How it works</a><a href="#proof">Live proof</a></nav>
          <div className="right">
            <ThemeToggle />
            {!user && <Link to="/login" className="btn ghost hide-sm">Sign in</Link>}
            <Link to={cta.to} className="btn primary">{user ? cta.label : 'Get started'}</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="v-hero">
          <img className="v-hero-bg" src="/img/hero.jpg" alt="" />
          <div className="v-hero-mid">
            <motion.h1 initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease: EASE }}>Lumina</motion.h1>
            <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.25, ease: EASE }}>Every supplier, one clean catalogue. Duplicate hotels merged, rooms mapped and prices compared, all in one place.</motion.p>
          </div>
          <motion.div className="v-strip" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.4, ease: EASE }}>
            <div className="v-strip-cells" data-testid="hero-stats">
              {stats.map(([label, value, hint]) => <div key={label}><span>{label}</span><b>{value || '—'}</b><small>{hint}</small></div>)}
            </div>
            <Link to={cta.to} className="v-explore" data-testid="hero-cta">Explore <ArrowRight size={16} /></Link>
          </motion.div>
        </section>

        <section className="container v-intro" id="value">
          <motion.div className="v-intro-top" {...reveal}>
            <span />
            <div className="v-chips">
              <span className="v-chip"><Layers size={13} color="var(--brand)" /> We are Lumina</span>
              <span className="v-chip"><Star size={13} color="#f5a524" fill="#f5a524" /> {SUPPLIERS.length} suppliers, one catalogue</span>
            </div>
            <div className="v-stack" aria-hidden="true">{SUPPLIERS.slice(0, 2).map((s) => <i key={s.id} style={{ background: s.color }}>{s.name[0]}</i>)}<i>+{SUPPLIERS.length - 2}</i></div>
          </motion.div>
          <motion.h2 className="v-mega" {...reveal}>Lumina means<br /><span>One Catalogue</span></motion.h2>
          <motion.div className="v-route" {...reveal} aria-hidden="true">
            <svg viewBox="0 0 170 40" width="170" height="40"><circle cx="6" cy="20" r="4" fill="var(--brand)" opacity=".55" /><path d="M14 20h112" stroke="var(--brand)" strokeWidth="1.5" strokeDasharray="4 4" /><circle cx="146" cy="20" r="14" fill="none" stroke="var(--brand)" strokeWidth="3" /><circle cx="146" cy="20" r="5" fill="var(--brand)" /><path d="M146 2v6M146 32v6M128 20h6M158 20h6" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" /></svg>
          </motion.div>

          <div className="v-value">
            <motion.div className="v-value-text" {...reveal}>
              <Tag n="01">Our Value</Tag>
              <h3>Not Your Usual<br />Supplier Feed</h3>
              <p>Five suppliers describe the same hotel five ways. Lumina works out what is really the same and shows it once, with the best price.</p>
              <Link to={cta.to} className="btn primary">{cta.label}</Link>
            </motion.div>
            <motion.div {...reveal} transition={{ ...reveal.transition, delay: 0.1 }}><Showcase live={live} /></motion.div>
          </div>
          <p className="v-note"><span className="live-dot" />{live?.real ? 'Hotel names and addresses are real (Wikivoyage). Supplier feeds, prices and star ratings are simulated around them, and photos show the city, not the hotel. Every number on this page was computed in your browser a moment ago.' : 'Every number on this page was computed in your browser a moment ago, on freshly generated supplier feeds. Photos show the city, not the hotel.'}</p>
        </section>

        <section className="container v-pick" id="destinations">
          <motion.div {...reveal}>
            <Tag>Unified Catalogue {new Date().getFullYear()}</Tag>
            <div className="v-pick-head">
              <h2 className="v-big">Pick the Place</h2>
              <p>Every card is one hotel, merged from several supplier listings, showing the cheapest offer found.</p>
            </div>
          </motion.div>
          <Destinations live={live} cta={cta} />
        </section>

        <section className="container lp-section" id="product">
          <div className="v-split">
            <motion.div {...reveal}>
              <Tag n="02">Product</Tag>
              <h2 className="v-big sm">One hotel shouldn’t appear five times at five prices.</h2>
              <p className="lp-lead">Each supplier describes the same hotel, room and tour differently. Lumina works out what is really the same, keeps what is really different, and gives your listing page one honest answer.</p>
            </motion.div>
            <motion.div {...reveal} transition={{ ...reveal.transition, delay: 0.1 }}>
              {live ? <MergeDemo live={live} /> : <div className="demo"><div className="demo-card" /></div>}
            </motion.div>
          </div>
          <Features live={live} />
        </section>

        <section className="container lp-section tight" id="how">
          <motion.div {...reveal}>
            <Tag n="03">How it works</Tag>
            <h2 className="v-big sm">From raw feeds to a ranked listing page in four steps.</h2>
          </motion.div>
          <Steps />
        </section>

        <section className="container lp-section tight" id="proof">
          <motion.div className="proof" {...reveal}>
            <Tag n="04">Live proof</Tag>
            <h2 className="v-big sm">Don’t take our word for it. Run it again.</h2>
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

        <section className="container">
          <motion.div className="v-band" {...reveal}>
            <img src="/img/goa.jpg" alt="" loading="lazy" />
            <div>
              <h2 className="v-big sm">See your whole supply in one place.</h2>
              <p>Create a workspace, change the seed and the noise level, and watch every stage of the pipeline work.</p>
              <div className="lp-cta">
                <Link to={cta.to} className="v-explore">{cta.label} <ArrowRight size={16} /></Link>
                {!user && <Link to="/login" className="btn on-dark lg">I already have an account</Link>}
              </div>
            </div>
          </motion.div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="container">
          <Logo />
          <span>Multi-supplier optimisation for hotels and sightseeing. Photos from Wikimedia Commons (<a href="/img/CREDITS.md" target="_blank" rel="noreferrer">credits</a>).{live?.real && <> Hotel listings © <a href="https://en.wikivoyage.org" target="_blank" rel="noreferrer">Wikivoyage</a> contributors, CC BY-SA.</>}</span>
          <div className="right"><a href="#destinations">Destinations</a><a href="#product">Product</a><a href="#proof">Live proof</a></div>
        </div>
      </footer>
    </div>
  );
}

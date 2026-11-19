import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Bus, Utensils, Zap, UserRound, Clock, Award, Star, Crown, ListOrdered, DoorOpen } from 'lucide-react';
import { Card, SupplierChip, fmt, pct } from '../components/ui';
import { CITIES } from '../engine/generator';
import { rankExperiences, rankAttractionsLive, TOUR_PERSONAS } from '../engine/tours';

const Cancel = ({ v }) => v.cancellation === 'unknown' ? null : <span className={`chip ${v.cancellation === 'free' ? 'green' : ''}`}>{v.cancellation === 'free' ? 'Free cancellation' : 'Non-refundable'}</span>;

const T = { none: null, shared: 'Shared transfer', private: 'Private transfer' };
const M = { none: null, breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', bbq: 'BBQ dinner' };
const money = (v) => (v == null ? <span className="dim">price not given</span> : `$${fmt(v)}`);
const TERMS = { free: 'Free cancellation', nonref: 'Non-refundable' };

/** Options that set a package apart (time of day, group size...) and its duration band. */
function Options({ v }) {
  const items = [...(v.options || []), ...(v.band && v.band !== 'any' ? [v.band] : [])];
  return items.length ? <div className="tag-list">{items.map((o) => <span key={o} className="chip">{o}</span>)}</div> : null;
}
const K = { standard: null, skip: 'Skip-the-line', vip: 'VIP access' };

function Inclusions({ inc }) {
  const items = [
    [Bus, T[inc.transfer], 'teal'], [Utensils, M[inc.meal], 'amber'], [Zap, K[inc.ticket], 'brand'], [UserRound, inc.guide ? 'Live guide' : null, 'green'],
    [DoorOpen, inc.access === 'outside' ? 'Outside only, entry not included' : null, 'rose'],
  ].filter((x) => x[1]);
  if (!items.length) return <span className="chip">{inc.access === 'entry' ? 'Entry included' : 'Entry only'}</span>;
  return <div className="tag-list">{items.map(([I, l, c]) => <span key={l} className={`chip ${c}`}><I size={11} />{l}</span>)}</div>;
}

function LiveAttractions({ atts }) {
  const merged = atts.filter((a) => a.suppliers > 1).length;
  // Listing-page order from real signals only (Wikipedia coverage, independent sources, guide picks, photo, info).
  const ranked = useMemo(() => (atts.length ? rankAttractionsLive(atts, atts[0].city) : []), [atts]);
  return (
    <>
      <Card>
        <h3>Attractions matched across sources</h3>
        <p className="sub" style={{ marginBottom: 0, lineHeight: 1.65 }}>{fmt(atts.reduce((a, x) => a + x.members.length, 0))} live listings became {fmt(atts.length)} attractions; {fmt(merged)} are confirmed by two or more sources. They are ranked for a listing page by real signals only: how many Wikipedia editions cover the place, how many independent sources list it, whether a travel guide recommends it, and whether a photo, hours or price are known. These sources publish places, not bookable packages; package comparison by price and inclusions switches on when an activities supplier is connected on the Data Sources page.</p>
      </Card>
      <div className="grid g3" data-testid="live-attractions">
        {ranked.slice(0, 60).map(({ attraction: a, parts, signals }, i) => {
          const img = a.members.map((x) => x.r.images?.[0]).find(Boolean);
          const desc = a.members.map((x) => x.r.description).sort((x, y) => y.length - x.length)[0];
          const hours = a.members.map((x) => x.r.hours).find(Boolean);
          const note = a.members.map((x) => x.r.priceNote).find(Boolean);
          return (
            <Card key={a.id} delay={Math.min(i, 12) * 0.03} className="hover-lift">
              {img && <img src={img} alt={a.name} loading="lazy" style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 10, marginBottom: 10 }} />}
              <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}><h3 style={{ margin: 0 }}>{a.name}</h3><span className="chip brand" style={{ flexShrink: 0 }}>{a.members.length} listing{a.members.length > 1 ? 's' : ''}</span></div>
              <div className="row wrap" style={{ gap: 6, margin: '8px 0' }}>{[...new Set(a.members.map((x) => x.r.supplier))].map((id) => <SupplierChip key={id} id={id} />)}</div>
              {desc && <p className="small" style={{ lineHeight: 1.55, color: 'var(--ink2)', margin: '0 0 6px' }}>{desc.length > 220 ? `${desc.slice(0, 220)}…` : desc}</p>}
              {(hours || note) && <div className="small dim">{[hours && `Open: ${hours}`, note && `Guide price: ${note}`].filter(Boolean).join(' · ')}</div>}
              {/* What the listings' own text says is included, read by the same parser that separates supplier packages. */}
              {(() => {
                const told = a.variants.filter((v) => v.inc.transfer !== 'none' || v.inc.meal !== 'none' || v.inc.ticket !== 'standard' || v.inc.guide || v.duration || v.cancellation !== 'unknown');
                if (!told.length) return null;
                return (
                  <div style={{ marginTop: 6 }} data-testid="live-inclusions">
                    <div className="small dim">{told.length > 1 ? `${told.length} different offers kept apart, read from the listing text:` : 'Read from the listing text:'}</div>
                    {told.slice(0, 3).map((v) => (
                      <div key={v.sig} className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                        <Inclusions inc={v.inc} />
                        {v.duration && <span className="chip"><Clock size={11} />{v.duration} h</span>}
                        <Cancel v={v} />
                      </div>
                    ))}
                  </div>
                );
              })()}
              {a.members.length > 1 && <div className="small dim" style={{ marginTop: 6 }}>Listed as: {[...new Set(a.members.map((x) => x.r.title))].slice(0, 4).join(' · ')}</div>}
              <details className="small" style={{ marginTop: 8 }} data-testid="attraction-why">
                <summary className="dim" style={{ cursor: 'pointer' }}>#{i + 1} · why this position</summary>
                {parts.filter((p) => p.adds > 0).map((p) => <div key={p.key} className="row between"><span>{p.label}</span><b className="mono">+{p.adds.toFixed(2)}</b></div>)}
                <div className="dim" style={{ marginTop: 4 }}>{signals._sitelinks} Wikipedia editions · {signals._sources} source{signals._sources > 1 ? 's' : ''}</div>
              </details>
            </Card>
          );
        })}
      </div>
      {atts.length > 60 && <div className="small dim">Showing the top 60 of {fmt(atts.length)} attractions.</div>}
    </>
  );
}

export default function Tours({ run }) {
  const [city, setCity] = useState(CITIES[0]?.name);
  const atts = run.tours.attractions.filter((a) => a.city === city).sort((a, b) => b.members.length - a.members.length);
  const [persona, setPersona] = useState('Balanced');
  const priced = run.tours.attractions.some((a) => a.priced);
  const ranked = useMemo(() => (priced ? rankExperiences(run.tours.attractions.filter((a) => a.priced), city, run.reliability, TOUR_PERSONAS[persona]) : []), [run, city, persona, priced]);
  const nlpShare = run.tours.parsed.length ? run.tours.parsed.filter((x) => x.p.source === 'nlp').length / run.tours.parsed.length : 0;
  const ev = run.tourEval;
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid g4">
        <Card><div className="small dim">Attraction match F1</div><div style={{ fontSize: 26, fontWeight: 800 }}>{ev.attr.measurable ? pct(ev.attr.f1) : '—'}</div>{run.live && <div className="small dim">on {fmt(ev.attr.labelled)} cross-referenced listings</div>}</Card>
        <Card delay={0.05}><div className="small dim">{priced ? 'Package (variant) F1' : 'Confirmed by 2+ sources'}</div><div style={{ fontSize: 26, fontWeight: 800 }}>{priced ? (ev.prod.measurable ? pct(ev.prod.f1) : '—') : fmt(run.tours.attractions.filter((a) => a.suppliers > 1).length)}</div></Card>
        <Card delay={0.1}><div className="small dim">{priced ? 'Inclusions read from free text' : 'Attractions with a photo'}</div><div style={{ fontSize: 26, fontWeight: 800 }}>{priced ? pct(nlpShare, 0) : fmt(run.tours.attractions.filter((a) => a.members.some((x) => x.r.images?.length)).length)}</div>{priced && <div className="small dim">listings with no structured fields</div>}</Card>
        <Card delay={0.15}><div className="small dim">Listings → packages</div><div style={{ fontSize: 26, fontWeight: 800 }}>{run.world.tourRecords.length} → {run.tours.attractions.reduce((a, x) => a + x.variants.length, 0)}</div></Card>
      </div>
      <div className="toolbar">
        {CITIES.map((c) => <button key={c.name} className={`persona ${city === c.name ? 'on' : ''}`} onClick={() => setCity(c.name)}>{c.name}</button>)}
      </div>
      {!priced && <LiveAttractions atts={atts} />}
      {priced && <Card>
        <div className="row between wrap" style={{ gap: 10 }}>
          <div><h3><ListOrdered size={16} /> Listing page for {city}</h3><p className="sub" style={{ marginBottom: 0 }}>One card per attraction. Each shows the package Lumina recommends for this traveller type, chosen on price after inclusions, rating, review volume, cancellation and supplier reliability.</p></div>
          <div className="row wrap" style={{ gap: 6 }}>{Object.keys(TOUR_PERSONAS).map((p) => <button key={p} className={`persona ${persona === p ? 'on' : ''}`} onClick={() => setPersona(p)} data-testid={`tour-persona-${p.split(' ')[0].toLowerCase()}`}>{p}</button>)}</div>
        </div>
        <div style={{ marginTop: 14 }} data-testid="tour-ranking">
          {ranked.map((x, i) => (
            <motion.div layout key={x.attraction.id} className="rank-item" transition={{ type: 'spring', stiffness: 350, damping: 30 }}>
              <div className={`rank-no ${i < 3 ? 'top' : ''}`}>{i === 0 ? <Crown size={16} /> : i + 1}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{x.attraction.name}</div>
                <div className="small dim row wrap" style={{ gap: 10, margin: '3px 0 6px' }}>
                  <span className="row" style={{ gap: 4 }}><Star size={12} />{(x.pick.variant.rating ?? 0).toFixed(2)} · {fmt(x.pick.variant.reviews)} reviews</span>
                  {x.pick.variant.duration && <span className="row" style={{ gap: 4 }}><Clock size={12} />{x.pick.variant.duration}h</span>}
                  <span>{x.options} package{x.options > 1 ? 's' : ''} · from ${fmt(x.from)}</span>
                </div>
                <div className="row wrap" style={{ gap: 6 }}><Inclusions inc={x.pick.variant.inc} /><Options v={x.pick.variant} /><Cancel v={x.pick.variant} /></div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 18, fontWeight: 800 }}>${fmt(x.pick.variant.min)}</div>
                <SupplierChip id={x.pick.lead.supplier} />
                <div className="small dim" style={{ marginTop: 3 }}>recommended package</div>
              </div>
            </motion.div>
          ))}
        </div>
      </Card>}
      {priced && <div className="grid g2">
        {atts.filter((a) => a.priced).map((a, ai) => (
          <Card key={a.id} delay={ai * 0.05}>
            <div className="row between"><h3>{a.name}</h3><span className="chip brand">{a.members.length} listings · {a.suppliers} suppliers</span></div>
            <p className="sub">{a.variants.length} distinct package{a.variants.length > 1 ? 's' : ''}. Prices are compared after subtracting the value of each package's inclusions.</p>
            <div className="grid" style={{ gap: 12 }}>
              {a.variants.map((v) => (
                <motion.div key={v.sig} className={`variant ${v.bestValue ? 'bestv' : ''}`} whileHover={{ y: -2 }}>
                  {v.bestValue && <span className="ribbon"><Award size={10} /> Best value</span>}
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <Inclusions inc={v.inc} />
                    <div style={{ textAlign: 'right' }}><b style={{ fontSize: 17 }}>{money(v.min)}</b>{v.min != null && v.max > v.min && <span className="small dim"> – ${fmt(v.max)}</span>}{v.adjusted != null && <div className="small dim">≈ ${fmt(v.adjusted)} with inclusions' value removed</div>}</div>
                  </div>
                  <div style={{ marginTop: 6 }}><Options v={v} /></div>
                  <div className="row small dim wrap" style={{ gap: 12, margin: '8px 0' }}>
                    {v.duration && <span className="row" style={{ gap: 4 }}><Clock size={12} />{v.duration}h</span>}
                    <span className="row" style={{ gap: 4 }}><Star size={12} />{(v.rating ?? 0).toFixed(2)} · {fmt(v.reviews)} reviews (merged)</span>
                    <Cancel v={v} />
                  </div>
                  {v.diff.length > 0 && <div className="tag-list" style={{ marginBottom: 8 }}>{v.diff.map((d) => <span key={d} className="chip rose">{d}</span>)}</div>}
                  <table><tbody>{v.offers.map((x) => (
                    <tr key={x.r.id}><td style={{ width: 130 }}><SupplierChip id={x.r.supplier} /></td><td className="small">{x.r.title}<div className="dim">{x.p.source === 'nlp' ? 'inclusions read from text' : 'structured feed'}{TERMS[x.p.cancellation] ? ` · ${TERMS[x.p.cancellation]}` : ''}</div></td><td style={{ textAlign: 'right' }}><b>{money(x.r.price)}</b></td></tr>
                  ))}</tbody></table>
                </motion.div>
              ))}
            </div>
          </Card>
        ))}
      </div>}
    </div>
  );
}

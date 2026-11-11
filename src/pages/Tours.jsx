import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Bus, Utensils, Zap, UserRound, Clock, Award, Star, Crown, ListOrdered } from 'lucide-react';
import { Card, SupplierChip, fmt, pct } from '../components/ui';
import { CITIES } from '../engine/generator';
import { rankExperiences, TOUR_PERSONAS } from '../engine/tours';

const Cancel = ({ v }) => v.cancellation === 'unknown' ? null : <span className={`chip ${v.cancellation === 'free' ? 'green' : ''}`}>{v.cancellation === 'free' ? 'Free cancellation' : 'Non-refundable'}</span>;

const T = { none: null, shared: 'Shared transfer', private: 'Private transfer' };
const M = { none: null, lunch: 'Lunch', dinner: 'Dinner', bbq: 'BBQ dinner' };
const K = { standard: null, skip: 'Skip-the-line', vip: 'VIP access' };

function Inclusions({ inc }) {
  const items = [
    [Bus, T[inc.transfer], 'teal'], [Utensils, M[inc.meal], 'amber'], [Zap, K[inc.ticket], 'brand'], [UserRound, inc.guide ? 'Live guide' : null, 'green'],
  ].filter((x) => x[1]);
  if (!items.length) return <span className="chip">Entry only</span>;
  return <div className="tag-list">{items.map(([I, l, c]) => <span key={l} className={`chip ${c}`}><I size={11} />{l}</span>)}</div>;
}

export default function Tours({ run }) {
  const [city, setCity] = useState(CITIES[0].name);
  const atts = run.tours.attractions.filter((a) => a.city === city).sort((a, b) => b.members.length - a.members.length);
  const [persona, setPersona] = useState('Balanced');
  const ranked = useMemo(() => rankExperiences(run.tours.attractions, city, run.reliability, TOUR_PERSONAS[persona]), [run, city, persona]);
  const nlpShare =run.tours.parsed.filter((x) => x.p.source === 'nlp').length / run.tours.parsed.length;
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid g4">
        <Card><div className="small dim">Attraction match F1</div><div style={{ fontSize: 26, fontWeight: 800 }}>{pct(run.tourEval.attr.f1)}</div></Card>
        <Card delay={0.05}><div className="small dim">Package (variant) F1</div><div style={{ fontSize: 26, fontWeight: 800 }}>{pct(run.tourEval.prod.f1)}</div></Card>
        <Card delay={0.1}><div className="small dim">Inclusions read from free text</div><div style={{ fontSize: 26, fontWeight: 800 }}>{pct(nlpShare, 0)}</div><div className="small dim">listings with no structured fields</div></Card>
        <Card delay={0.15}><div className="small dim">Listings → packages</div><div style={{ fontSize: 26, fontWeight: 800 }}>{run.world.tourRecords.length} → {run.tours.attractions.reduce((a, x) => a + x.variants.length, 0)}</div></Card>
      </div>
      <div className="toolbar">
        {CITIES.map((c) => <button key={c.name} className={`persona ${city === c.name ? 'on' : ''}`} onClick={() => setCity(c.name)}>{c.name}</button>)}
      </div>
      <Card>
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
                  <span className="row" style={{ gap: 4 }}><Star size={12} />{x.pick.variant.rating.toFixed(2)} · {fmt(x.pick.variant.reviews)} reviews</span>
                  {x.pick.variant.duration && <span className="row" style={{ gap: 4 }}><Clock size={12} />{x.pick.variant.duration}h</span>}
                  <span>{x.options} package{x.options > 1 ? 's' : ''} · from ${fmt(x.from)}</span>
                </div>
                <div className="row wrap" style={{ gap: 6 }}><Inclusions inc={x.pick.variant.inc} /><Cancel v={x.pick.variant} /></div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 18, fontWeight: 800 }}>${fmt(x.pick.variant.min)}</div>
                <SupplierChip id={x.pick.lead.supplier} />
                <div className="small dim" style={{ marginTop: 3 }}>recommended package</div>
              </div>
            </motion.div>
          ))}
        </div>
      </Card>
      <div className="grid g2">
        {atts.map((a, ai) => (
          <Card key={a.id} delay={ai * 0.05}>
            <div className="row between"><h3>{a.name}</h3><span className="chip brand">{a.members.length} listings · {a.suppliers} suppliers</span></div>
            <p className="sub">{a.variants.length} distinct package{a.variants.length > 1 ? 's' : ''}. Prices are compared after subtracting the value of each package's inclusions.</p>
            <div className="grid" style={{ gap: 12 }}>
              {a.variants.map((v) => (
                <motion.div key={v.sig} className={`variant ${v.bestValue ? 'bestv' : ''}`} whileHover={{ y: -2 }}>
                  {v.bestValue && <span className="ribbon"><Award size={10} /> Best value</span>}
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <Inclusions inc={v.inc} />
                    <div style={{ textAlign: 'right' }}><b style={{ fontSize: 17 }}>${fmt(v.min)}</b>{v.max > v.min && <span className="small dim"> – ${fmt(v.max)}</span>}<div className="small dim">≈ ${fmt(v.adjusted)} with inclusions' value removed</div></div>
                  </div>
                  <div className="row small dim wrap" style={{ gap: 12, margin: '8px 0' }}>
                    {v.duration && <span className="row" style={{ gap: 4 }}><Clock size={12} />{v.duration}h</span>}
                    <span className="row" style={{ gap: 4 }}><Star size={12} />{v.rating.toFixed(2)} · {fmt(v.reviews)} reviews (merged)</span>
                    <Cancel v={v} />
                  </div>
                  {v.diff.length > 0 && <div className="tag-list" style={{ marginBottom: 8 }}>{v.diff.map((d) => <span key={d} className="chip rose">{d}</span>)}</div>}
                  <table><tbody>{v.offers.map((x) => (
                    <tr key={x.r.id}><td style={{ width: 130 }}><SupplierChip id={x.r.supplier} /></td><td className="small">{x.r.title}<div className="dim">{x.p.source === 'nlp' ? 'inclusions read from text' : 'structured feed'}</div></td><td style={{ textAlign: 'right' }}><b>${fmt(x.r.price)}</b></td></tr>
                  ))}</tbody></table>
                </motion.div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

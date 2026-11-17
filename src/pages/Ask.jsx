import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Clock, MapPin, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { Card, SupplierChip, fmt } from '../components/ui';
import { ask, EXAMPLES } from '../engine/ask';

const BOARD = { RO: 'Room only', BB: 'Breakfast', HB: 'Half board', FB: 'Full board', AI: 'All inclusive' };
const T = { shared: 'Shared transfer', private: 'Private transfer' }, M = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', bbq: 'BBQ dinner' }, K = { skip: 'Skip-the-line', vip: 'VIP access' };

export default function Ask({ run, resolved }) {
  const [text, setText] = useState(EXAMPLES[0]);
  const [query, setQuery] = useState(EXAMPLES[0]);
  const ctx = useMemo(() => ({ entities: resolved.entities, attractions: run.tours.attractions, reliability: run.reliability }), [run, resolved]);
  const answer = useMemo(() => ask(query, ctx), [query, ctx]);
  const go = (q) => { setText(q); setQuery(q); };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card className="ask-card">
        <h3><Sparkles size={16} /> Ask the catalogue in plain English</h3>
        <p className="sub">Lumina reads your request, turns it into filters you can see, and answers from the merged catalogue: hotels, rooms and experiences from all {Object.keys(run.reliability).length} suppliers at once. It runs in your browser with no external AI service.</p>
        <form className="ask-form" onSubmit={(e) => { e.preventDefault(); setQuery(text); }}>
          <div className="search"><Sparkles size={15} /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. 4-star hotels in Tokyo under $300 with breakfast" data-testid="ask-input" aria-label="Your request" /></div>
          <button className="btn primary" type="submit" data-testid="ask-go">Ask <ArrowRight size={14} /></button>
        </form>
        <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
          {EXAMPLES.map((q) => <button key={q} className={`persona ${q === query ? 'on' : ''}`} onClick={() => go(q)}>{q}</button>)}
        </div>
      </Card>

      <Card>
        <div className="row between wrap" style={{ gap: 10, alignItems: 'flex-start' }}>
          <div>
            <div className="small dim">Understood as · {answer.domain === 'tours' ? 'Experiences' : 'Hotels'}</div>
            <div className="tag-list" style={{ marginTop: 6 }} data-testid="ask-chips">
              {answer.chips.length ? answer.chips.map((c) => <span key={c.key} className="chip brand">{c.label}</span>) : <span className="chip">No filters recognised: showing everything</span>}
            </div>
          </div>
          <b data-testid="ask-summary" style={{ maxWidth: 520 }}>{answer.summary}</b>
        </div>
      </Card>

      <div className="grid g2" data-testid="ask-results">
        <AnimatePresence mode="popLayout">
          {answer.results.slice(0, 12).map((x, i) => answer.domain === 'tours' ? (
            <motion.div layout key={x.attraction.id + x.variant.sig} className="card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: i * 0.03 }}>
              <div className="row between" style={{ alignItems: 'flex-start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0 }}>{x.attraction.name}</h3>
                  <div className="small dim row wrap" style={{ gap: 10, marginTop: 4 }}>
                    <span className="row" style={{ gap: 4 }}><MapPin size={12} />{x.attraction.city}</span>
                    {x.variant.duration && <span className="row" style={{ gap: 4 }}><Clock size={12} />{x.variant.duration} h</span>}
                    <span className="row" style={{ gap: 4 }}><Star size={12} />{x.variant.rating.toFixed(2)} · {fmt(x.variant.reviews)} reviews</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}><b style={{ fontSize: 20 }}>${fmt(x.offer.price)}</b><div><SupplierChip id={x.offer.supplier} /></div></div>
              </div>
              <div className="tag-list" style={{ marginTop: 10 }}>
                {[T[x.variant.inc.transfer], M[x.variant.inc.meal], K[x.variant.inc.ticket], x.variant.inc.guide && 'Live guide'].filter(Boolean).map((l) => <span key={l} className="chip teal">{l}</span>)}
                {x.variant.value === 0 && <span className="chip">Entry only</span>}
                <span className={`chip ${x.variant.cancellation === 'free' ? 'green' : ''}`}>{x.variant.cancellation === 'free' ? 'Free cancellation' : 'Non-refundable'}</span>
              </div>
              <div className="small dim" style={{ marginTop: 8 }}>{x.matching} supplier offer{x.matching > 1 ? 's' : ''} for this exact package</div>
            </motion.div>
          ) : (
            <motion.div layout key={x.entity.id} className="card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: i * 0.03 }}>
              <div className="row between" style={{ alignItems: 'flex-start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0 }}>{x.entity.golden.name}</h3>
                  <div className="small dim row wrap" style={{ gap: 10, marginTop: 4 }}>
                    <span className="row" style={{ gap: 4 }}><MapPin size={12} />{x.entity.golden.city} · {x.dist.toFixed(1)} km from centre</span>
                    <span className="row" style={{ gap: 4 }}><Star size={12} />{x.entity.golden.stars ?? '?'}★ · {x.entity.golden.rating ? x.entity.golden.rating.toFixed(1) : '—'}/10</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}><b style={{ fontSize: 20 }}>${fmt(x.offer.price)}</b><div><SupplierChip id={x.offer.supplier} /></div></div>
              </div>
              <div className="tag-list" style={{ marginTop: 10 }}>
                <span className="chip">{x.room.cls} · {x.room.bed === 'Unspecified' ? 'bed not stated' : x.room.bed}{x.room.view !== 'None' ? ` · ${x.room.view} view` : ''}</span>
                <span className="chip teal">{BOARD[x.board]}</span>
                <span className={`chip ${x.offer.refundable ? 'green' : ''}`}>{x.offer.refundable ? <><ShieldCheck size={11} /> Free cancel {x.offer.freeCancelDays}d</> : 'Non-refundable'}</span>
                <span className="chip">{x.offer.payment}</span>
              </div>
              <div className="small dim" style={{ marginTop: 8 }}>{x.matching} matching offer{x.matching > 1 ? 's' : ''} across {x.entity.suppliers.length} supplier{x.entity.suppliers.length > 1 ? 's' : ''} · cheapest shown</div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {answer.results.length > 12 && <div className="small dim" style={{ textAlign: 'center' }}>Showing the first 12 of {answer.results.length}.</div>}
    </div>
  );
}

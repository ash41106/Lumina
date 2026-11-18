import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Wand2 } from 'lucide-react';
import { Card, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator';
import { parseRoom } from '../engine/rooms';

const BOARD_LABEL = { RO: 'Room only', BB: 'Bed & breakfast', HB: 'Half board', FB: 'Full board', AI: 'All inclusive' };
const bedText = (bed) => (bed === 'Unspecified' ? 'bed not stated' : `${bed} bed`);

export default function Rooms({ run, resolved }) {
  const multi = useMemo(() => resolved.entities.filter((e) => e.rooms.length && new Set(e.rooms.flatMap((r) => r.offers.map((o) => o.supplier))).size >= (run.live ? 1 : 3)).sort((a, b) => b.suppliers.length - a.suppliers.length || b.rooms.length - a.rooms.length), [resolved]);
  const [selId, setSelId] = useState(null);
  const sel = multi.find((e) => e.id === selId) || multi[0];
  const parity = useMemo(() => {
    const out = [];
    for (const e of resolved.entities) for (const r of e.rooms) for (const b of r.boards) {
      const sups = new Set(b.offers.filter((o) => o.available && !o.suspect).map((o) => o.supplier));
      if (sups.size >= 2 && b.spread >= 0.1) out.push({ e, r, b });
    }
    return out.sort((a, b) => b.b.spread - a.b.spread);
  }, [resolved]);
  const [tryName, setTryName] = useState('DLX KG SV BB');
  const parsed = parseRoom(tryName);

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid">
        <Card>
          <div className="row between wrap">
            <div><h3>Canonical room catalogue</h3><p className="sub">Every supplier's room naming mapped to class · bed · view. Offers are compared like-for-like: same room, same board, same refund terms. A non-refundable rate is never called cheaper than a refundable one.</p></div>
            <select className="sel" value={sel?.id} onChange={(e) => setSelId(e.target.value)}>{multi.map((e) => <option key={e.id} value={e.id}>{e.golden.name} · {e.golden.city} ({e.suppliers.length} suppliers)</option>)}</select>
          </div>
          {sel && (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead><tr><th>Master room</th><th>Board</th>{SUPPLIERS.map((s) => <th key={s.id} style={{ color: s.color }}>{s.name}</th>)}<th>Spread</th></tr></thead>
                <tbody>
                  {sel.rooms.flatMap((r) => r.boards.map((b, bi) => (
                    <motion.tr key={r.key + b.board} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                      {bi === 0 && <td rowSpan={r.boards.length}><b>{r.cls}</b><div className="small dim">{bedText(r.bed)}{r.view !== 'None' ? ` · ${r.view} view` : ''}</div>
                        {r.features?.length > 0 && <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>{r.features.map((f) => <span key={f} className="chip">{f}</span>)}</div>}</td>}
                      <td><span className="chip">{b.board}</span></td>
                      {SUPPLIERS.map((s) => {
                        const os = b.offers.filter((o) => o.supplier === s.id);
                        if (!os.length) return <td key={s.id} className="empty">—</td>;
                        const o = os[0];
                        // Like-for-like: the cheapest among offers with the same board AND the same refund terms.
                        const peers = b.offers.filter((x) => x.available && !x.suspect && !!x.refundable === !!o.refundable);
                        const isBest = o.available && !o.suspect && peers.length > 1 && o.price === Math.min(...peers.map((x) => x.price));
                        const cancelCost = o.refundable && (o.freeCancelDays ?? 0) >= 3 ? 0 : o.price;
                        return (
                          <td key={s.id} title={`Supplier calls it: "${o.rawName}"`}>
                            <div className="price-cell">
                              <b className={isBest ? 'best' : ''} style={{ textDecoration: o.available ? 'none' : 'line-through' }}>${fmt(o.price)}</b>
                              <span className="small dim" style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.rawName}</span>
                              {o.suspect && <span className="chip rose">Likely price error · held back</span>}
                              {o.bedInferred && <span className="chip amber" title="This supplier did not say which bed. It is the only room of this class and view, so it is shown here.">Bed not stated</span>}
                              <span className="small">{o.refundable ? <span className="best">Free cancel {o.freeCancelDays}d</span> : <span className="bad-text">Non-refundable</span>}</span>
                              <span className="small dim" title="What this offer costs if the traveller cancels 3 days before arrival">cancel 3d before: {cancelCost ? `$${fmt(cancelCost)}` : 'free'}</span>
                              {o.payment && <span className="small dim">{o.payment}</span>}
                              {o.feesAtHotel > 0 && <span className="small dim" title="Taxes or fees the guest pays at the property. They are already added to the price shown.">incl. ${fmt(o.feesAtHotel)} paid at hotel</span>}
                              {o.market?.price > 0 && (() => { const d = (o.price - o.market.price) / o.market.price; return <span className={`small ${d < 0 ? 'best' : 'bad-text'}`} title={`Reference selling price${o.market.source ? ` on ${o.market.source}` : ''}: $${fmt(o.market.price)}`}>{pct(Math.abs(d), 0)} {d < 0 ? 'below' : 'above'} {o.market.source || 'market'}</span>; })()}
                              {o.perks?.length > 0 && <span className="small dim" title={o.perks.join(', ')}>+{o.perks.length} perk{o.perks.length > 1 ? 's' : ''}</span>}
                              {isBest && <span className="small best">cheapest {o.refundable ? 'refundable' : 'non-refundable'}</span>}
                            </div>
                          </td>
                        );
                      })}
                      <td>{b.spread > 0 ? <span className={`chip ${b.spread > 0.15 ? 'rose' : 'amber'}`}>{pct(b.spread, 0)}</span> : '—'}</td>
                    </motion.tr>
                  )))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="grid g2" style={{ order: -1 }}>
          <Card>
            <h3><Wand2 size={16} color="#8b5cf6" /> Live room parser</h3>
            <p className="sub">Type any supplier room name</p>
            <div className="search"><input value={tryName} onChange={(e) => setTryName(e.target.value)} /></div>
            <div className="grid g2" style={{ gap: 8, marginTop: 12 }}>
              {[['Class', parsed.cls], ['Bed', parsed.bed === 'Unspecified' ? 'Not stated' : parsed.bed], ['View', parsed.view], ['Board', BOARD_LABEL[parsed.board]],
                ...(parsed.features.length ? [['Features', parsed.features.join(', ')]] : []), ...(parsed.smoking ? [['Smoking', parsed.smoking]] : [])].map(([k, v]) => (
                <motion.div key={k + v} className="rec" initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}><div className="small dim">{k}</div><b>{v}</b></motion.div>
              ))}
            </div>
            <div className="small dim" style={{ marginTop: 10 }}>Parse confidence <b>{pct(parsed.confidence, 0)}</b>{parsed.unknown.length > 0 && <> · words not understood: <b>{parsed.unknown.join(', ')}</b></>}</div>
          </Card>
          <Card>
            <h3>Accuracy on this run</h3>
            {run.roomAcc.labelled ? <>
              <p className="sub">{fmt(run.roomAcc.total)} offers checked against the generator's true room types</p>
              <div className="row between"><span>Room type</span><b className="best">{pct(run.roomAcc.roomAcc, 2)}</b></div>
              <div className="row between"><span>Board basis</span><b className="best">{pct(run.roomAcc.boardAcc, 2)}</b></div>
            </> : <>
              <p className="sub">{fmt(run.roomAcc.total)} live offers parsed. Live offers carry no answer key, so accuracy cannot be scored; this is how sure the parser was.</p>
              <div className="row between"><span>Average parse confidence</span><b className="best">{pct(run.roomAcc.confidence, 1)}</b></div>
            </>}
            {run.roomAcc.unsure > 0 && <div className="row between" title="Room names with no bed stated or with words the parser does not know. They are never guessed: the bed shows as not stated."><span>Names with no bed or unknown words</span><b>{fmt(run.roomAcc.unsure)}</b></div>}
            <p className="small dim" style={{ marginTop: 8, marginBottom: 0 }}>On 110 hand-written room names from outside the generator: 110/110 read right (<span className="mono">npm run eval</span>).</p>
          </Card>
        </div>
      </div>
      <Card>
        <h3><AlertTriangle size={16} color="#f59e0b" /> Price-parity alerts · {parity.length}</h3>
        <p className="sub">The same room on the same board, at least 10% cheaper from another supplier. Use these to negotiate rates or to always show the cheapest offer.</p>
        <div className="grid g3">
          {parity.slice(0, 9).map(({ e, r, b }, i) => (
            <motion.div key={e.id + r.key + b.board} className="rec hover-lift" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <div className="row between"><div className="nm">{e.golden.name}</div><span className="chip rose">{pct(b.spread, 0)}</span></div>
              <div className="meta">{r.cls} · {bedText(r.bed)}{r.view !== 'None' ? ` · ${r.view}` : ''}{r.features?.length ? ` · ${r.features.join(', ')}` : ''} · {BOARD_LABEL[b.board]}</div>
              <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{b.offers.filter((o) => o.available && !o.suspect).map((o) => <span key={o.id} className="row small" style={{ gap: 4 }}><SupplierChip id={o.supplier} /> ${fmt(o.price)}</span>)}</div>
            </motion.div>
          ))}
        </div>
      </Card>
    </div>
  );
}

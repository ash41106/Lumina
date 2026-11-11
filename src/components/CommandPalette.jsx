import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search } from 'lucide-react';

/** Ctrl/⌘+K launcher. `commands`: [{ id, label, hint, icon, run }] */
export default function CommandPalette({ open, onClose, commands }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => words.every((w) => `${c.label} ${c.hint || ''}`.toLowerCase().includes(w)));
  }, [q, commands]);
  useEffect(() => { if (open) { setQ(''); setIdx(0); inputRef.current?.focus(); } }, [open]);
  useEffect(() => { setIdx(0); }, [q]);
  const pick = (c) => { onClose(); c.run(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(list.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && list[idx]) { e.preventDefault(); pick(list[idx]); }
    else if (e.key === 'Escape') onClose();
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="palette-backdrop" onMouseDown={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <motion.div className="palette" role="dialog" aria-label="Command palette" data-testid="palette" onMouseDown={(e) => e.stopPropagation()} initial={{ opacity: 0, y: -14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}>
            <div className="palette-input"><Search size={17} /><input ref={inputRef} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Jump to a page or run a command…" aria-label="Search commands" /><span className="kbd">Esc</span></div>
            <div className="palette-list">
              {list.map((c, i) => (
                <button key={c.id} className={`palette-item ${i === idx ? 'on' : ''}`} onMouseEnter={() => setIdx(i)} onClick={() => pick(c)}>
                  {c.icon && <c.icon size={16} />} {c.label} {c.hint && <small>{c.hint}</small>}
                </button>
              ))}
              {!list.length && <div className="palette-empty">No commands match “{q}”.</div>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

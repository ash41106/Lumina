import { Fragment } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { COVERAGE, coverageStatus } from '../evidence';

const TONE = { good: 'green', info: 'brand', warn: 'amber' };
const AREA = { Hotels: 'Hotels', Sightseeing: 'Sightseeing', Both: 'Hotels and sightseeing' };

/**
 * The problem statement line by line: what it asks, how Lumina answers, the measured result and what backs it today.
 * `open(page)` makes each line a link into the workspace; without it the lines are plain rows.
 */
export default function Coverage({ priced = false, open, compact = false }) {
  const areas = [...new Set(COVERAGE.map((c) => c.area))];
  return (
    <div className={`cov ${compact ? 'compact' : ''}`} data-testid="coverage">
      <div className="cov-head" aria-hidden="true"><span>The problem statement asks</span><span>How Lumina answers</span><span>Result</span><span>Backed by</span></div>
      {areas.map((area) => (
        <Fragment key={area}>
          <div className="cov-area">{AREA[area]}</div>
          {COVERAGE.filter((c) => c.area === area).map((c) => {
            const s = coverageStatus(c.kind, priced);
            const Row = open ? 'button' : 'div';
            return (
              <Row key={c.ask} className="cov-row" {...(open ? { type: 'button', onClick: () => open(c.page) } : {})}>
                <b className="cov-ask">{c.ask}</b>
                {!compact && <span className="cov-how">{c.how}</span>}
                <span className="cov-proof mono">{c.proof}</span>
                <span className="cov-status"><span className={`chip dot ${TONE[s.tone]}`}>{s.label}</span>{open && <ArrowUpRight size={14} className="cov-go" />}</span>
              </Row>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

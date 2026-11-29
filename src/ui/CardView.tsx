import { useState } from 'react';
import type { AidStationCard } from '../engine/race';
import type { Race } from '../engine/types';
import { speak } from '../state/device';

export function CardView({
  race,
  card,
  checked,
  onToggle,
}: {
  race: Race;
  card: AidStationCard;
  checked: string[];
  onToggle?: (key: string) => void;
}) {
  const [why, setWhy] = useState(false);
  const Line = ({ k, text, reason, uncertain }: { k: string; text: string; reason?: string; uncertain?: boolean }) => {
    const on = checked.includes(k);
    return (
      <li>
        <button className={`check ${on ? 'on' : ''}`} onClick={() => onToggle?.(k)} aria-pressed={on}>
          <span className="box" aria-hidden>
            {on ? '✓' : ''}
          </span>
          <span className="check-text">
            <b>{text}</b>
            {reason && <span className={`reason ${uncertain ? 'uncertain' : ''}`}> ({reason})</span>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <article className="card" aria-label="Aid Station Card">
      <div className="card-next">
        <span className="label">NEXT</span> {card.headline}
      </div>
      <div className="card-eta">
        <span className="label">ETA</span> <b>{card.etaText}</b>
        <div className="card-arrive">arrive {card.arriveText}</div>
      </div>
      {card.status.length > 0 && (
        <div className={`card-status level-${card.statusLevel}`} role={card.statusLevel !== 'ok' ? 'alert' : undefined}>
          {card.status.join(' ')}
        </div>
      )}

      <h3 className="card-h">TAKE</h3>
      {card.take.length ? (
        <ul className="checks">
          {card.take.map((t) => (
            <Line key={t.key} k={t.key} text={t.text} reason={t.reason} />
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing to add from your food list.</p>
      )}

      {card.gearLines.length > 0 && (
        <>
          <h3 className="card-h">GEAR</h3>
          <ul className="checks">
            {card.gearLines.map((g) => (
              <Line key={g.key} k={g.key} text={g.text} reason={g.reason} uncertain={g.uncertain} />
            ))}
          </ul>
        </>
      )}

      {card.notes.length > 0 && (
        <ul className="card-notes">
          {card.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      <div className="row gap wrap">
        <button className="btn" onClick={() => speak(card.speech)}>
          🔊 Read again
        </button>
        <button className="btn" onClick={() => setWhy(!why)} aria-expanded={why}>
          Why?
        </button>
      </div>
      {why && (
        <ol className="why">
          {card.why.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
          <li className="muted">Targets are yours. {race.capacity.description ? `Capacity: ${race.capacity.description}.` : ''}</li>
        </ol>
      )}
    </article>
  );
}

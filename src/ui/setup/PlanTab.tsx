import { goalPlan, sortedStations } from '../../engine/race';
import { formatDayClock, formatDuration } from '../../engine/time';
import type { Race, StationType } from '../../engine/types';
import { fmtDist } from '../../engine/units';
import { useStore } from '../../state/store';
import { Badge, Field, HMMInput, NumInput, Section } from '../kit';
import { TYPE_LABEL } from './StationsTab';

export function PlanTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const plan = goalPlan(race);
  const st = sortedStations(race);
  const tz = race.timezone;
  const setPlan = (p: Partial<Race['plan']>) => update(race.id, (r) => ({ ...r, plan: { ...r.plan, ...p } }));

  return (
    <>
      <Section title="Goal">
        <div className="grid3">
          <Field label="Goal finish (h:mm)" hint="Includes time at aid stations. Leave empty to plan by hand per section.">
            <HMMInput value={race.plan.goalFinishMin} onChange={(v) => setPlan({ goalFinishMin: v })} placeholder="e.g. 30:00" />
          </Field>
          <Field label="Fade (%)" hint="How much slower per effort-mile the end is than the start. 0 spreads time evenly by effort.">
            <NumInput value={race.plan.fadePct * 100} digits={0} onChange={(v) => setPlan({ fadePct: Math.max(0, (v ?? 0) / 100) })} />
          </Field>
          <Field label="Pace without a goal (min per effort-mile)">
            <NumInput value={race.plan.defaultPaceMinPerEffortMile} digits={1} onChange={(v) => v && setPlan({ defaultPaceMinPerEffortMile: v })} />
          </Field>
        </div>
        <h3>Planned stop time by station type (min)</h3>
        <div className="grid4">
          {(['water', 'full', 'dropbag', 'sleep'] as StationType[]).map((t) => (
            <Field key={t} label={TYPE_LABEL[t]}>
              <NumInput
                value={race.plan.stopMinByType[t]}
                digits={0}
                onChange={(v) => setPlan({ stopMinByType: { ...race.plan.stopMinByType, [t]: v ?? 0 } })}
              />
            </Field>
          ))}
        </div>
        <p className="muted">
          Moving {formatDuration(plan.totalMovingMin)} + stops {formatDuration(plan.totalStopMin)} = {formatDuration(plan.totalMovingMin + plan.totalStopMin)}
        </p>
      </Section>

      <Section title="Plan by section">
        {st.length < 2 ? (
          <p className="empty">Add at least a start and finish in Aid stations.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>To</th>
                  <th>Dist</th>
                  <th>Pace</th>
                  <th>Goal moving</th>
                  <th>Planned arrival</th>
                  <th>Cutoff</th>
                </tr>
              </thead>
              <tbody>
                {race.sections.map((s, i) => {
                  const to = st[i + 1];
                  const ps = plan.sections[i];
                  const arr = plan.stations[i + 1]?.plannedArrival;
                  const margin = to?.cutoff !== undefined && arr !== undefined ? (to.cutoff - arr) / 60000 : undefined;
                  return (
                    <tr key={`${s.fromId}-${s.toId}`}>
                      <td>
                        <b>{to?.name}</b>
                        <div className="muted small">mile {to?.mile.toFixed(1)}</div>
                      </td>
                      <td>{fmtDist(s.miles, race.units.system)}</td>
                      <td>{ps.goalPace.toFixed(1)}</td>
                      <td>
                        <HMMInput
                          ariaLabel={`Goal moving time to ${to?.name}`}
                          value={s.goalMinutesOverride}
                          placeholder={formatDuration(ps.goalMovingMin).replace(' min', 'm')}
                          onChange={(v) => update(race.id, (r) => ({ ...r, sections: r.sections.map((x, j) => (j === i ? { ...x, goalMinutesOverride: v } : x)) }))}
                        />
                      </td>
                      <td>{arr !== undefined ? formatDayClock(arr, tz) : ''}</td>
                      <td>
                        {to?.cutoff !== undefined ? (
                          <>
                            {formatDayClock(to.cutoff, tz)}{' '}
                            {margin !== undefined && (
                              <Badge tone={margin < 0 ? 'bad' : margin < race.prediction.cutoffWarnMin ? 'warn' : 'ok'}>
                                {margin < 0 ? '-' : '+'}
                                {formatDuration(Math.abs(margin))}
                              </Badge>
                            )}
                          </>
                        ) : (
                          <span className="muted">none</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Pace is minutes per effort-mile. Type a goal moving time (h:mm) in a row to fix that section; the rest is spread by effort.</p>
      </Section>
    </>
  );
}

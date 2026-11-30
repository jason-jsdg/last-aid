import { getPhase } from '../../engine/race';
import { useRace, useStore } from '../../state/store';
import { Companion, Icons } from '../Companion';
import { go } from '../router';
import { AlarmsTab } from '../setup/AlarmsTab';
import { ChecklistTab } from '../setup/ChecklistTab';
import { CourseTab } from '../setup/CourseTab';
import { FoodTab } from '../setup/FoodTab';
import { GearTab } from '../setup/GearTab';
import { PlanTab } from '../setup/PlanTab';
import { PreviewTab } from '../setup/PreviewTab';
import { SettingsTab } from '../setup/SettingsTab';
import { StationsTab } from '../setup/StationsTab';

const TABS: { id: string; label: string }[] = [
  { id: 'course', label: 'Course' },
  { id: 'stations', label: 'Aid stations' },
  { id: 'plan', label: 'Goal plan' },
  { id: 'food', label: 'Food + targets' },
  { id: 'gear', label: 'Gear + weather' },
  { id: 'alarms', label: 'Alarms' },
  { id: 'preview', label: 'Try the card' },
  { id: 'checklist', label: 'Pre-race checklist' },
  { id: 'settings', label: 'Settings' },
];

export function Setup({ raceId, tab }: { raceId: string; tab: string }) {
  const race = useRace(raceId)!;
  const Tab =
    {
      course: CourseTab,
      stations: StationsTab,
      plan: PlanTab,
      food: FoodTab,
      gear: GearTab,
      alarms: AlarmsTab,
      preview: PreviewTab,
      checklist: ChecklistTab,
      settings: SettingsTab,
    }[tab] ?? CourseTab;

  const deleteRace = useStore((s) => s.deleteRace);
  const duplicateRace = useStore((s) => s.duplicateRace);
  const finishNow = useStore((s) => s.finishNow);
  const isRun = race.kind === 'long_run';
  const i = Math.max(0, TABS.findIndex((t) => t.id === tab));
  const current = TABS[i];
  const next = TABS[i + 1];
  const started = getPhase(race).kind !== 'not_started';

  return (
    <main className="page setup has-companion">
      <header className="top">
        <div className="grow">
          <h1 className="ellipsis">{race.name}</h1>
          <p className="sub">{current.label}</p>
        </div>
      </header>
      <Tab race={race} />
      {next && (
        <a className="btn btn-ghost full next-link" href={`#/race/${raceId}/setup/${next.id}`}>
          Next: {next.label} ›
        </a>
      )}
      <Companion
        label="Race actions"
        sheetTitle={race.name}
        sheet={[
          {
            id: 'run',
            label: started ? 'Back to race mode' : isRun ? 'Go to start' : 'Race mode',
            detail: started ? undefined : 'Pack from the card, then start when you head out.',
            primary: true,
            onClick: () => go(`/race/${raceId}/run`),
          },
          { id: 'guide', label: 'Guided setup', detail: 'Course, pace, fuel and conditions in four steps.', onClick: () => go(`/race/${raceId}/wizard/1`) },
          { id: 'preview', label: 'Try the card', detail: 'Pretend arrival times, nothing logged.', onClick: () => go(`/race/${raceId}/setup/preview`) },
          { id: 'checklist', label: 'Pre-race checklist', detail: 'Airplane-mode, alarm and voice tests.', onClick: () => go(`/race/${raceId}/setup/checklist`) },
        ]}
        actions={[
          {
            id: 'sections',
            label: 'Sections',
            icon: Icons.list,
            submenu: TABS.map((t) => ({ id: t.id, label: t.label, current: t.id === current.id, onClick: () => go(`/race/${raceId}/setup/${t.id}`) })),
          },
          ...(started && getPhase(race).kind !== 'finished'
            ? [
                {
                  id: 'end',
                  label: isRun ? 'End run' : 'End race',
                  icon: Icons.flag,
                  onClick: () => {
                    if (confirm(`End ${race.name} now? Alarms stop. You can still review it.`)) {
                      finishNow(raceId);
                      go(`/race/${raceId}/post`);
                    }
                  },
                },
              ]
            : []),
          { id: 'review', label: 'Review', icon: Icons.chart, onClick: () => go(`/race/${raceId}/post`) },
          { id: 'dup', label: 'Duplicate', icon: Icons.copy, onClick: () => go(`/race/${duplicateRace(raceId)}/setup/course`) },
          { id: 'home', label: 'Home', icon: Icons.home, onClick: () => go('/') },
          {
            id: 'delete',
            label: 'Delete',
            icon: Icons.trash,
            destructive: true,
            onClick: () => {
              if (confirm(`Delete ${race.name}? This removes its plan and any race log.`)) {
                deleteRace(raceId);
                go('/');
              }
            },
          },
        ]}
      />
    </main>
  );
}

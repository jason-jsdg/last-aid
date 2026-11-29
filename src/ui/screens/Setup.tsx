import { useRace } from '../../state/store';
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

  return (
    <main className="page setup">
      <header className="top">
        <button className="btn btn-ghost" onClick={() => go('/')}>
          ‹ Races
        </button>
        <h1 className="ellipsis">{race.name}</h1>
        <button className="btn btn-primary" onClick={() => go(`/race/${raceId}/run`)}>
          Race mode
        </button>
      </header>
      <nav className="tabs" aria-label="Setup sections">
        {TABS.map((t) => (
          <a key={t.id} href={`#/race/${raceId}/setup/${t.id}`} className={t.id === tab ? 'tab active' : 'tab'} aria-current={t.id === tab ? 'page' : undefined}>
            {t.label}
          </a>
        ))}
      </nav>
      <Tab race={race} />
    </main>
  );
}

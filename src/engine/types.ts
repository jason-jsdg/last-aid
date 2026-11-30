// Core data types for Last Aid. Internal units are always imperial:
// miles, feet, °F, minutes, epoch milliseconds. Fluid is stored in ml
// (that is how runners label flasks and drink mixes). Conversion to
// metric happens only at display time.

export type StationType = 'start' | 'water' | 'full' | 'dropbag' | 'sleep' | 'finish';

export interface TrackPoint {
  lat: number;
  lon: number;
  /** elevation in feet, may be undefined if the GPX has none */
  eleFt?: number;
  /** epoch ms, only present in recorded tracks */
  time?: number;
}

export interface Waypoint {
  name: string;
  lat: number;
  lon: number;
  eleFt?: number;
}

/** A course profile: track points plus cumulative distance in miles. */
export interface Profile {
  points: TrackPoint[];
  cumMiles: number[];
  totalMiles: number;
}

export interface AidStation {
  id: string;
  name: string;
  mile: number;
  lat?: number;
  lon?: number;
  elevationFt?: number;
  type: StationType;
  /** epoch ms */
  cutoff?: number;
  /** override for planned stop minutes at this station */
  plannedStopMin?: number;
}

export interface Section {
  fromId: string;
  toId: string;
  miles: number;
  gainFt: number;
  lossFt: number;
  highPointFt?: number;
  lowPointFt?: number;
  /** water sources along the section, as miles from the section start */
  waterSourcesMi?: number[];
  /** manual goal minutes for this section (moving time) */
  goalMinutesOverride?: number;
  /** manual gain override if there is no GPX */
  gainOverrideFt?: number;
  lossOverrideFt?: number;
  highPointOverrideFt?: number;
  /** timed sections (long runs with no distance): effort-miles to use instead of distance and climb */
  effortMilesOverride?: number;
}

export interface FoodItem {
  id: string;
  name: string;
  /** what one serving is, e.g. "1 packet" or "500 ml bottle" */
  serving?: string;
  calories: number;
  carbsG: number;
  fatG?: number;
  proteinG?: number;
  sodiumMg: number;
  potassiumMg?: number;
  calciumMg?: number;
  chlorideMg?: number;
  magnesiumMg?: number;
  fluidMl: number;
  /** relative weight of how much of the carb need this item covers; 0 = not auto-packed for carbs */
  carbShare: number;
  /** used to cover remaining sodium after carb items */
  sodiumSupplement: boolean;
  /** extra spoken names, used by the voice parser */
  aliases: string[];
  /** show as a quick-log button */
  quickLog: boolean;
}

export interface TempBand {
  /** band applies when the forecast high in the section is at or above this °F */
  aboveF: number;
  carbsGPerH?: number;
  fluidMlPerH?: number;
  sodiumMgPerH?: number;
}

export interface Targets {
  carbsGPerH: number;
  fluidMlPerH: number;
  sodiumMgPerH: number;
  bands: TempBand[];
}

export interface CarryCapacity {
  /** total fluid capacity in ml */
  fluidMl: number;
  /** soft limit on food servings that fit in the pack */
  foodServingsSoftLimit: number;
  /** human description, e.g. "2 x 500 ml flasks + 1.5 L bladder" */
  description: string;
}

export type GearCondition = 'dark' | 'temp_below' | 'rain' | 'dark_duration_over' | 'ends_in_sun_after_night' | 'always';

export interface CustomGearRule {
  id: string;
  item: string;
  condition: GearCondition;
  /** °F for temp_below, hours for dark_duration_over, percent for rain */
  threshold?: number;
  enabled: boolean;
}

export interface GearSettings {
  darkMode: 'sunset' | 'civil';
  jacketBelowF: number;
  glovesHatBelowF: number;
  spareBatteryDarkHours: number;
  spareBatteryAfterMidnight: boolean;
  /** if darkness ends within this many minutes of leaving, say "headlamp only for the first N min" */
  headlampShortMin: number;
  rainProbPct: number;
  sunProtection: boolean;
  /** °F drop per 1000 ft of climb */
  lapseRateFPer1000: number;
  custom: CustomGearRule[];
}

export interface PredictionSettings {
  /** feet of climbing that equal one flat mile */
  ftPerEffortMile: number;
  /** optional: feet of descent that equal one flat mile, 0 = ignore descent */
  descentFtPerEffortMile: number;
  weights: number[];
  /** sections needed before predictions rely fully on actual data */
  fullConfidenceSections: number;
  /** extra time for darkness, e.g. 0.05 = +5% */
  nightFactor: number;
  fastMultiplier: number;
  slowMultiplier: number;
  /** cutoff margin below which the card warns (minutes) */
  cutoffWarnMin: number;
}

export interface PlanSettings {
  /** goal finish in minutes from start, includes stops */
  goalFinishMin?: number;
  /** default planned stop minutes by station type */
  stopMinByType: Record<StationType, number>;
  /** how much slower the last mile is than the first, e.g. 0.25 = 25% fade */
  fadePct: number;
  /** pace used when there is no goal at all, min per effort-mile */
  defaultPaceMinPerEffortMile: number;
  /** what the runner told us about their pace (guided setup) */
  pacing?: PacingInput;
}

/** One known performance: a past result, or a typical pace at a distance. */
export interface PacePoint {
  miles: number;
  /** total minutes for that distance (pace × miles for a pace entry) */
  minutes: number;
  /** climbing on that course, if known */
  gainFt?: number;
  label?: string;
}

export interface PacingInput {
  mode: 'goal' | 'results' | 'paces';
  points: PacePoint[];
}

/** How the runner's body handles conditions; set at the start of setup. */
export interface ConditionSettings {
  /** adjust rates per section for the conditions */
  auto: boolean;
  sweat: 'light' | 'average' | 'heavy';
  saltySweater: boolean;
  /** stomach struggles with solid carbs in heat */
  heatSensitiveStomach: boolean;
  heat: boolean;
  sun: boolean;
  humidity: boolean;
  cold: boolean;
  altitude: boolean;
  climbing: boolean;
}

export type AlarmKind = 'carbs' | 'fluid' | 'sodium';

export interface AlarmConfig {
  kind: AlarmKind;
  enabled: boolean;
  intervalMin: number;
  /** navigator.vibrate pattern */
  vibration: number[];
}

export interface AlarmSettings {
  shared: boolean;
  sharedIntervalMin: number;
  alarms: AlarmConfig[];
  carryMissed: boolean;
  snoozeMin: number;
  speak: boolean;
}

export interface HourlyForecast {
  time: number;
  tempF: number;
  precipProb: number;
  /** relative humidity %, when the forecast has it */
  humidity?: number;
  /** cloud cover %, when the forecast has it */
  cloudPct?: number;
}

export interface StationForecast {
  stationId: string;
  fetchedAt: number;
  hours: HourlyForecast[];
}

export interface StationLog {
  stationId: string;
  arrivedAt?: number;
  departedAt?: number;
  source: 'tap' | 'geofence' | 'edit';
  /** sleep periods while at this station */
  sleeps?: { start: number; end?: number }[];
  /** what was packed on leaving: food id -> servings, plus water */
  packed?: { items: Record<string, number>; waterMl: number };
  /** prediction made when leaving, for post-race review */
  predicted?: { fastMin: number; likelyMin: number; slowMin: number };
  /** per-hour rates for the section ahead, adjusted for conditions; alarms use these */
  rates?: { carbsGPerH: number; fluidMlPerH: number; sodiumMgPerH: number; summary?: string };
}

export interface IntakeLog {
  id: string;
  time: number;
  foodItemId?: string;
  /** for "+ water" logs or alarms with no food item */
  waterMl?: number;
  quantity: number;
  source: 'alarm' | 'button' | 'voice';
  status: 'done' | 'skipped';
  alarmKind?: AlarmKind;
  /** nutrient amounts this entry represents (for alarms) */
  carbsG?: number;
  sodiumMg?: number;
  fluidMl?: number;
}

export interface Note {
  id: string;
  time: number;
  kind: 'feeling_bad' | 'voice_unparsed' | 'text';
  text?: string;
  audioDataUrl?: string;
  lat?: number;
  lon?: number;
  /** voice clip waiting to be turned into text (offline, or Gemini not reached yet) */
  pending?: boolean;
  /** last transcription failure, shown on Review */
  error?: string;
}

export interface UnitSettings {
  system: 'imperial' | 'metric';
}

export interface Race {
  id: string;
  /** 'long_run' is a quick practice run planned by time; missing means race */
  kind?: 'race' | 'long_run';
  name: string;
  /** epoch ms */
  start: number;
  timezone: string;
  createdAt: number;
  profile?: Profile;
  stations: AidStation[];
  sections: Section[];
  foods: FoodItem[];
  targets: Targets;
  capacity: CarryCapacity;
  gear: GearSettings;
  prediction: PredictionSettings;
  plan: PlanSettings;
  alarms: AlarmSettings;
  units: UnitSettings;
  forecasts: StationForecast[];
  checklist: Record<string, boolean>;
  // race-mode state
  stationLogs: StationLog[];
  intake: IntakeLog[];
  notes: Note[];
  /** manual edits to "still in pack" for the current stop */
  packOverride?: { stationId: string; items: Record<string, number>; waterMl: number };
  /** alarm runtime state, keyed by kind or 'all' in shared mode */
  alarmState?: AlarmState;
  /** ticked lines on the current card */
  cardChecks?: { stationId: string; keys: string[] };
  /** optional GPS auto-arrival */
  geofence?: { enabled: boolean; radiusM: number };
  /** wake-up alarm while sleeping, epoch ms */
  wakeAt?: number;
  /** runner said "keep going" on a race that looked forgotten */
  resumedAt?: number;
  /** condition adjustments; missing on races made before Nov 30, 2026 */
  conditions?: ConditionSettings;
  /** guided setup finished */
  setupDone?: boolean;
}

export type AlarmKey = AlarmKind | 'all';

export interface AlarmState {
  lastHandled: Partial<Record<AlarmKey, number>>;
  snoozedUntil: Partial<Record<AlarmKey, number>>;
  carry: Partial<Record<AlarmKind, number>>;
}

export type RacePhase =
  | { kind: 'not_started' }
  | { kind: 'moving'; fromIndex: number; departedAt: number }
  | { kind: 'at_station'; index: number; arrivedAt: number }
  | { kind: 'sleeping'; index: number; arrivedAt: number; sleepStart: number }
  | { kind: 'finished'; finishedAt: number };

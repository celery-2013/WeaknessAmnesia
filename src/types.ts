// ============================================================================
// Workout Tracker — Type Definitions
// ============================================================================

// --- Enums ------------------------------------------------------------------

export type ExerciseType = "strength" | "cardio" | "mobility" | "other";

export type Equipment =
  | "bodyweight" | "barbells" | "dumbbells" | "kettlebells" | "machines"
  | "cables" | "bands" | "free-weights" | "other";

export type SimilarityMethod = "embedding" | "muscle_activation";

export type SetType = "warmup" | "working" | "drop" | "failure" | "backoff";

export type LoadModifier = "total" | "added" | "assisted" | "bodyweight";

export type WeightUnit = "kg" | "lb";

export type BodyRegion = "upper" | "core" | "lower";

export type WorkoutStatus = "in_progress" | "completed" | "cancelled";

export type GroupType =
  | "standard" | "superset" | "circuit" | "complex"
  | "emom" | "tabata" | "amrap";

export type ActivationType = "primary" | "secondary";

export type ExportType = "full_backup" | "workouts" | "template" | "exercises";

// The 23 canonical muscles
export type MuscleId =
  | "abs" | "obliques" | "lower-back"
  | "lats" | "trapezius"
  | "front-deltoids" | "middle-deltoids" | "rear-deltoids" | "rotator-cuff"
  | "chest"
  | "biceps" | "triceps" | "forearm-flexors" | "forearm-extensors"
  | "neck"
  | "glutes" | "hip-flexor" | "adductors" | "abductors"
  | "quads" | "hamstrings"
  | "calves" | "tibialis-anterior";

// --- Muscle Taxonomy --------------------------------------------------------

export interface Muscle {
  id: string;
  name: string;
  muscleGroupId: string;
}

export interface MuscleGroup {
  id: string;
  name: string;
  region: BodyRegion;
  muscles: Muscle[];
}

// --- Exercise Catalog -------------------------------------------------------

export interface ExerciseMedia {
  images: string[];
  videoUrl: string | null;
}

export interface Exercise {
  id: string;
  /** Display name in the data layer's current language (see docs/i18n.md) */
  name: string;
  type: ExerciseType;
  equipment: Equipment;
  instructions: string;
  notes: string;
  primaryMuscles: string[];    // canonical muscle ids
  secondaryMuscles: string[];  // canonical muscle ids
  muscleGroups: string[];      // derived from primaryMuscles (see domain/taxonomy)
  media: ExerciseMedia;
  isUserCreated: boolean;
  /**
   * True for aid-based exercises (band/machine assistance, e.g. Assisted
   * Pull-Up, Banded Muscle-Up). New sets default to loadModifier "assisted"
   * and the weight is treated as aid subtracted from body weight.
   */
  isAssisted: boolean;
  /**
   * Kept only so old imports still resolve (e.g. StrengthLog's deprecated
   * entries). Never returned by search.
   */
  isHidden: boolean;
  /** If this is a "my version" copy of a catalog exercise, the original's id. */
  derivedFromId: string | null;
  createdAt: string;
}

/**
 * Multi-criteria exercise search. All criteria are AND-combined;
 * array values are OR-combined within a criterion.
 */
export interface ExerciseFilter {
  /** Free text — matches exercise name, muscle name, or muscle-group name */
  query?: string;
  types?: ExerciseType[];
  equipment?: Equipment[];
  /** Match exercises activating ANY of these muscles (primary or secondary) */
  muscleIds?: string[];
  /** Match exercises with ANY of these muscles as PRIMARY */
  primaryMuscleIds?: string[];
  /** Match exercises whose primary muscles fall in ANY of these groups */
  muscleGroupIds?: string[];
  isUserCreated?: boolean;
  /** Result ordering. Default "most_used". */
  sort?: ExerciseSort;
}

export type ExerciseSort = "most_used" | "least_used" | "name";

// --- Similarity & Embeddings -----------------------------------------------

export interface SimilarExercise {
  exerciseId: string;
  name: string;
  similarity: number;
  method: SimilarityMethod;
}

export interface ExerciseEmbedding {
  exerciseId: string;
  model: string;
  dim: number;
  vector: Float32Array;
}

// --- Sets -------------------------------------------------------------------

export interface WorkoutSet {
  id: string;
  order: number;
  setType: SetType;
  weight: number;
  weightUnit: WeightUnit;
  loadModifier: LoadModifier;
  reps: number | null;
  durationSeconds: number | null;
  targetReps: number | null;
  rpe: number | null;
  rir: number | null;
  restSeconds: number;
  completed: boolean;
  completedAt: string | null;
}

export type WorkoutSetInput = Omit<WorkoutSet, "id" | "completedAt" | "order"> & {
  id?: string;
  completedAt?: string | null;
  /** Defaults to MAX(order_index)+1 within the entry when omitted. */
  order?: number;
};

// --- Exercise Entries -------------------------------------------------------

export interface ExerciseEntry {
  id: string;
  exerciseId: string;
  order: number;
  notes: string;
  sets: WorkoutSet[];
}

export interface TemplateEntry {
  id: string;
  exerciseId: string;
  order: number;
  notes: string;
  setDefaults: SetDefaults;
}

export interface SetDefaults {
  warmupSets: number;
  workingSets: number;
  targetReps: number;
  restSeconds: number;
  weightUnit: WeightUnit;
}

// --- Exercise Groups --------------------------------------------------------

export interface GroupConfig {
  restBetweenRoundsSeconds?: number;
  rounds?: number;
  intervalSeconds?: number;
  totalMinutes?: number;
  workSeconds?: number;
  restSeconds?: number;
  timeCapSeconds?: number;
}

export interface ExerciseGroup {
  id: string;
  groupType: GroupType;
  order: number;
  config: GroupConfig;
  entries: ExerciseEntry[];
}

export interface TemplateExerciseGroup {
  id: string;
  groupType: GroupType;
  order: number;
  config: GroupConfig;
  entries: TemplateEntry[];
}

// --- Workouts ---------------------------------------------------------------

export interface Workout {
  id: string;
  name: string;
  createdFrom: string | null;
  startedAt: string;
  finishedAt: string | null;
  status: WorkoutStatus;
  notes: string;
  exerciseGroups: ExerciseGroup[];
}

// --- Workouts ---------------------------------------------------------------
export interface WorkoutSummary {
  id: string;
  name: string;
  startedAt: string;
  finishedAt: string | null;
  status: WorkoutStatus;
  durationMinutes: number;
  totalVolumeKg: number;
  exerciseNames: string[];
  primaryMuscleNames: string[]; // Updated from primaryMuscleIds
}


// --- Templates --------------------------------------------------------------

export interface TemplateSource {
  type: "user" | "imported";
  author: string | null;
  originalId: string | null;
  importedAt: string | null;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  source: TemplateSource;
  exerciseGroups: TemplateExerciseGroup[];
}

// --- Settings ---------------------------------------------------------------

export interface RestTimerSettings {
  defaultWarmupSeconds: number;
  defaultWorkingSeconds: number;
  defaultDropSeconds: number;
  vibration: boolean;
  sound: boolean;
}

export interface DisplaySettings {
  carouselItems: number;
  heatmapDefaultDays: number;
}

export type PrLookback = "3m" | "6m" | "12m" | "all" | "since";

export interface WorkoutPrefs {
  /**
   * When true, adding an exercise to a workout pre-fills the sets from your
   * most recent session of that exercise (all sets, unchecked).
   */
  prefillLastSession: boolean;
  /** How far back to look when detecting personal records. */
  prLookback: PrLookback;
  /** Only used when prLookback === "since" (ISO date). */
  prSinceDate: string | null;
}

export interface StatsSettings {
  /** When false, warm-up sets are excluded from every statistic. */
  countWarmupSets: boolean;
  /**
   * Governs "added" and "bodyweight" sets only ("assisted" always uses body
   * weight). When true: added = (bw + w) × reps, bodyweight = bw × reps.
   * When false: added = w × reps, bodyweight = 0.
   */
  countBodyweightVolume: boolean;
}

export type Gender = "male" | "female" | "other" | "unspecified";

export interface UserProfile {
  name: string;
  gender: Gender;
  bodyweightKg: number;
  preferredUnit: WeightUnit;
}

export interface AppSettings {
  user: UserProfile;
  restTimer: RestTimerSettings;
  display: DisplaySettings;
  stats: StatsSettings;
  workoutPrefs: WorkoutPrefs;
  /** App language: "auto" follows the phone (see i18n/locales.ts) */
  language: import("./i18n/locales").LocalePreference;
}

// --- Visualization ----------------------------------------------------------

export interface DateRange {
  from: string;
  to: string;
}

export interface MuscleIntensity {
  muscleId: string;
  muscleName: string;
  muscleGroupId: string;
  primarySets: number;
  secondarySets: number;
  totalSets: number;
  primaryVolumeKg: number;
  secondaryVolumeKg: number;
  totalVolumeKg: number;
  primaryTimeSeconds: number;
  secondaryTimeSeconds: number;
  totalTimeSeconds: number;
}

export interface MuscleGroupIntensity {
  muscleGroupId: string;
  muscleGroupName: string;
  region: BodyRegion;
  muscles: MuscleIntensity[];
  totalSets: number;
  totalVolumeKg: number;
  totalTimeSeconds: number;
}

export type HeatmapData = MuscleIntensity[];

export interface TimeSeriesPoint {
  date: string;
  sets: number;
  volumeKg: number;
  durationMinutes: number;
  totalReps: number;        
  heaviestWeightKg: number; 
  workoutCount: number;     
}

export type VolumeOverTime = {
  grouping: "muscle" | "muscle_group" | "full_body";
  label: string;
  series: TimeSeriesPoint[];
};

// --- Export / Import --------------------------------------------------------

export interface ExportEnvelope {
  exportVersion: number;
  exportedAt: string;
  appName: "WorkoutTracker";
  type: ExportType;
  data: {
    settings?: AppSettings;
    muscles?: MuscleGroup[];
    exercises?: Exercise[];
    workouts?: Workout[];
    templates?: WorkoutTemplate[];
  };
}

export interface CsvSetRow {
  workoutId: string;
  workoutName: string;
  date: string;
  startedAt: string;
  finishedAt: string;
  groupType: GroupType;
  groupOrder: number;
  exerciseId: string;
  exerciseName: string;
  exerciseType: ExerciseType;
  exerciseEquipment: Equipment;
  entryOrder: number;
  setOrder: number;
  setType: SetType;
  weight: number;
  weightUnit: WeightUnit;
  loadModifier: LoadModifier;
  reps: number | null;
  durationSeconds: number | null;
  targetReps: number | null;
  rpe: number | null;
  rir: number | null;
  restSeconds: number;
  completed: boolean;
  completedAt: string | null;
  primaryMuscles: string;
  secondaryMuscles: string;
}

// --- Database Adapter -------------------------------------------------------

export interface DatabaseAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

# Settings Reference

Settings are stored in the `settings` table as JSON-encoded values under six keys. `SettingsRepository.getAll()` merges DB rows with hardcoded defaults, so missing keys are always safe.

---

## User Profile (`key = "user"`)

```typescript
interface UserProfile {
  name: string;               // default ""
  gender: "male" | "female" | "other" | "unspecified"; // default "unspecified"
  bodyweightKg: number;       // default 70
  preferredUnit: "kg" | "lb"; // default "kg"
}
```

**`bodyweightKg`** is critical for volume calculations on bodyweight and assisted exercises. Set it in Settings → Profile before logging pull-ups or band-assisted movements.

---

## Language (`key = "language"`)

```typescript
type LocalePreference = "auto" | "en" | "es-419" | "pt-BR"; // default "auto"
```

`"auto"` follows the phone (any Spanish → `es-419`, any Portuguese → `pt-BR`, anything else → `en`). Changing it in Settings switches the interface **and** the exercise catalog immediately; user-created exercises keep the text the user wrote. Read with `dl.settings.getLanguage()`, write with `setLanguage()` — in the UI use `useI18n().setPreference()`, which also updates the data layer. Details: [Languages (i18n)](i18n.md).

---

## Rest Timer (`key = "restTimer"`)

```typescript
interface RestTimerSettings {
  defaultWarmupSeconds: number;  // default 60
  defaultWorkingSeconds: number; // default 120
  defaultDropSeconds: number;    // default 30
  vibration: boolean;            // default true
  sound: boolean;                // default true
}
```

The rest timer auto-starts when a set is marked complete. The duration used depends on the set's type:
- `warmup` → `defaultWarmupSeconds`
- `drop` → `defaultDropSeconds`
- all others → `defaultWorkingSeconds`

**Background behavior**: When the app is backgrounded or the screen turns off, a system notification is scheduled to fire at `now + remaining seconds`. The OS delivers this reliably even with the screen off. The in-app countdown corrects itself when the app returns to the foreground via wall-clock comparison.

If `vibration = false`, neither the in-app `Vibration.vibrate()` nor the notification channel vibration fires.

---

## Display (`key = "display"`)

```typescript
interface DisplaySettings {
  carouselItems: number;      // default 10 — workouts shown in Home carousel
  heatmapDefaultDays: number; // default 30 — initial heatmap period (days)
}
```

---

## Statistics (`key = "stats"`)

```typescript
interface StatsSettings {
  countWarmupSets: boolean;       // default false
  countBodyweightVolume: boolean; // default true
}
```

These two toggles change **all** volume, set count, and PR calculations across the entire app — live workout summary, history heatmap, volume charts, and PR detection.

### `countWarmupSets` (default: off)

When **off** (default): warmup sets are excluded from all statistics — they don't contribute to volume, set counts, or heaviest weight, and they can never trigger a PR badge.

When **on**: warmup sets count the same as working sets.

> Most users keep this off because warmup weights are intentionally sub-maximal and would distort volume and PR benchmarks.

### `countBodyweightVolume` (default: on)

Controls whether your bodyweight (`bodyweightKg`) is included in volume for bodyweight and modified-load exercises:

| Exercise type | Toggle ON | Toggle OFF |
|---|---|---|
| Pull-up (`bodyweight`) | `70 kg × reps` | `0` |
| Weighted dip (`added`, +10 kg) | `(70 + 10) × reps` | `10 × reps` |
| Band-assisted pull-up (`assisted`, 20 kg assist) | `max(70−20, 0) × reps = 50 × reps` | `max(0−20, 0) × reps = 0` |
| Barbell bench (`total`, 100 kg) | `100 × reps` | `100 × reps` (unaffected) |

Turning this off makes it easier to track **external load only**, which is useful if you prefer not to let bodyweight fluctuations affect your volume numbers.

---

## Workout Preferences (`key = "workoutPrefs"`)

```typescript
interface WorkoutPrefs {
  prefillLastSession: boolean;   // default true
  prLookback: "3m" | "6m" | "12m" | "all" | "since"; // default "all"
  prSinceDate: string | null;    // ISO 8601 date, used when prLookback = "since"
}
```

### `prefillLastSession`

When **on**: adding an exercise auto-fills sets from the most recent completed session for that exercise (same weight, reps, set type). Gives you a starting point to beat.

When **off**: adds a single blank set instead.

### `prLookback` — Personal Record Window

Determines how far back the app looks when deciding if a completed set is a personal record.

| Value | Description |
|---|---|
| `"3m"` | Only compares against the last 3 months |
| `"6m"` | Last 6 months |
| `"12m"` | Last 12 months |
| `"all"` | All-time record (default) |
| `"since"` | Custom start date specified in `prSinceDate` |

A narrower window (e.g. `"3m"`) means PRs are easier to hit — useful if returning from injury or a training block reset. The all-time window is the most meaningful for long-term progress tracking.

PR detection always excludes warmup sets and zero-weight sets, regardless of this setting.

---

## Accessing Settings in Code

```typescript
// Read all settings
const settings = await dl.settings.getAll();

// Read a specific group
const user = await dl.settings.get<UserProfile>('user');

// Update (partial merge — unspecified fields are preserved)
await dl.settings.updateUser({ bodyweightKg: 80 });
await dl.settings.updateStats({ countWarmupSets: true });
await dl.settings.updateRestTimer({ defaultWorkingSeconds: 90 });
await dl.settings.updateWorkoutPrefs({ prLookback: '6m' });
```

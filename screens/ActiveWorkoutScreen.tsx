import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  ScrollView, TextInput, Alert, Pressable, Vibration, Platform, ToastAndroid,
  AppState,
} from 'react-native';
import {
  initRestNotifications, scheduleRestEndNotification, cancelRestEndNotification,
} from '../src/utils/restNotification';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import {
  Plus, Check, ChevronUp, ChevronDown, X,
  HelpCircle, RotateCcw, Play, Pause, Trophy, Pencil,
} from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import { SET_TYPE_DEFS, nextSetType, setTypeText } from '../src/domain/setTypes';
import { useI18n } from '../src/providers/I18nProvider';
import { muscleName } from '../src/i18n/taxonomyNames';
import { formatDateTime, formatInt, formatNumber, parseDecimal } from '../src/i18n/format';
import NumberInput from '../components/NumberInput';
import SetTypeInfoModal from '../components/SetTypeInfoModal';
import SummaryBody from '../components/SummaryBody';
import type {
  Workout, Exercise, SetType, RestTimerSettings, WorkoutSetInput,
} from '../src/types';
import {
  DEFAULT_STATS_POLICY, effectiveWeight, setCounts, setVolume, type StatsPolicy,
} from '../src/domain/stats';

export default function ActiveWorkoutScreen({ navigation, route }: any) {
  const dl = useDataLayer();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const notifText = {
    channelName: t('notif.channel'), title: t('notif.restTitle'), body: t('notif.restBody'),
  };
  // Edit mode: opened from a past workout's ⋮ menu. Clock is frozen, no rest bar.
  const editWorkoutId: string | undefined = route?.params?.editWorkoutId;
  const isEditMode = !!editWorkoutId;
  const [seconds, setSeconds] = useState(0);
  const [setTypeInfoOpen, setSetTypeInfoOpen] = useState(false);
  const [prSetIds, setPrSetIds] = useState<Set<string>>(new Set());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [editStart, setEditStart] = useState<Date | null>(null);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [workoutName, setWorkoutName] = useState(() => t('workout.defaultName'));
  const [exerciseCache, setExerciseCache] = useState<Record<string, Exercise>>({});
  const [reorderingGroupId, setReorderingGroupId] = useState<string | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const [isLoading, setIsLoading] = useState(true);

  // Rest timer
  const [restSettings, setRestSettings] = useState<RestTimerSettings | null>(null);
  const [restRemaining, setRestRemaining] = useState(0);
  const [restRunning, setRestRunning] = useState(false);
  const restRemainingRef = useRef(0);
  restRemainingRef.current = restRemaining;
  const restRunningRef = useRef(false);
  restRunningRef.current = restRunning;
  // Timestamp recorded when the app moves to background (for rest-timer correction on resume).
  const backgroundAtRef = useRef<number | null>(null);
  // finishedAt of the workout being edited — stable ref so the elapsed display can
  // recalculate live when the user changes the start time.
  const editFinishedAtRef = useRef<string | null>(null);

  // Stats policy (warm-up exclusion, body-weight volume) from settings
  const [statsPolicy, setStatsPolicy] = useState<StatsPolicy>(DEFAULT_STATS_POLICY);

  // In-flight text-box writes. reload() awaits them so a stats read can never
  // race ahead of a pending set update (e.g. tapping ✓ straight from the
  // keyboard used to read the set back half-written).
  const pendingWritesRef = useRef<Set<Promise<unknown>>>(new Set());
  const trackWrite = useCallback((p: Promise<unknown>) => {
    const tracked = p.catch(() => {}); // tracking never rejects
    pendingWritesRef.current.add(tracked);
    void tracked.then(() => { pendingWritesRef.current.delete(tracked); });
  }, []);

  useEffect(() => {
    dl.settings.getAll().then(s => {
      setRestSettings(s.restTimer);
      setRestRemaining(s.restTimer.defaultWorkingSeconds);
      setStatsPolicy({ ...s.stats, bodyweightKg: s.user.bodyweightKg });
      void initRestNotifications(notifText);
    });
  }, [dl]);

  // Rest countdown (foreground only — background handled via scheduled notification)
  useEffect(() => {
    if (!restRunning) return;
    const interval = setInterval(() => {
      const next = restRemainingRef.current - 1;
      if (next <= 0) {
        setRestRunning(false);
        setRestRemaining(0);
        if (restSettings?.vibration !== false) Vibration.vibrate([0, 400, 200, 400]);
        void cancelRestEndNotification();
      } else {
        setRestRemaining(next);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [restRunning, restSettings]);

  // AppState listener — corrects rest timer display when returning from background
  // and cancels the scheduled notification (interval takes over in foreground).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        backgroundAtRef.current = Date.now();
      } else if (state === 'active' && backgroundAtRef.current !== null) {
        if (restRunningRef.current) {
          const elapsed = Math.floor((Date.now() - backgroundAtRef.current) / 1000);
          const remaining = restRemainingRef.current - elapsed;
          void cancelRestEndNotification();
          if (remaining <= 0) {
            setRestRunning(false);
            setRestRemaining(0);
            // Notification already vibrated — don't double-vibrate here.
          } else {
            setRestRemaining(remaining);
          }
        }
        backgroundAtRef.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const restDefaultFor = useCallback((setType: SetType): number => {
    if (!restSettings) return 90;
    if (setType === 'warmup') return restSettings.defaultWarmupSeconds;
    if (setType === 'drop') return restSettings.defaultDropSeconds;
    return restSettings.defaultWorkingSeconds;
  }, [restSettings]);

  // On mount: resume an in-progress workout OR create a new one
  useEffect(() => {
    (async () => {
      try {
        if (editWorkoutId) {
          // Editing a past session — load it, freeze the clock.
          const existing = await dl.workouts.getById(editWorkoutId);
          if (existing) {
            setWorkout(existing);
            setWorkoutName(existing.name);
            setEditStart(new Date(existing.startedAt));
            editFinishedAtRef.current = existing.finishedAt ?? null;
            const dur = existing.finishedAt
              ? Math.floor((new Date(existing.finishedAt).getTime() - new Date(existing.startedAt).getTime()) / 1000)
              : 0;
            setSeconds(dur);
            const cache: Record<string, Exercise> = {};
            for (const g of existing.exerciseGroups) {
              for (const e of g.entries) {
                if (!cache[e.exerciseId]) {
                  const ex = await dl.exercises.getById(e.exerciseId);
                  if (ex) cache[e.exerciseId] = ex;
                }
              }
            }
            setExerciseCache(cache);
          }
          setIsLoading(false);
          return;
        }

        const inProgress = await dl.workouts.getByStatus('in_progress');
        if (inProgress.length > 0) {
          // Resume existing workout
          const existing = inProgress[0];
          setWorkout(existing);
          setWorkoutName(existing.name);
          // Calculate elapsed time from startedAt
          const elapsed = Math.floor((Date.now() - new Date(existing.startedAt).getTime()) / 1000);
          setSeconds(elapsed);
          startTimeRef.current = new Date(existing.startedAt).getTime();

          // Cache exercise names
          const cache: Record<string, Exercise> = {};
          for (const g of existing.exerciseGroups) {
            for (const e of g.entries) {
              if (!cache[e.exerciseId]) {
                const ex = await dl.exercises.getById(e.exerciseId);
                if (ex) cache[e.exerciseId] = ex;
              }
            }
          }
          setExerciseCache(cache);
        } else {
          // Create new workout
          const w = await dl.workoutService.startEmpty(t('workout.defaultName'));
          setWorkout(w);
          startTimeRef.current = Date.now();
        }
      } catch (err) {
        console.error('Failed to init workout:', err);
      }
      setIsLoading(false);
    })();
  }, []);

  // Timer — counts from actual start time (frozen in edit mode)
  useEffect(() => {
    if (isEditMode) return;
    const interval = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [isEditMode]);

  // In edit mode: live-update the elapsed display whenever the start time changes.
  // Clamps to 0 so picking a start time after finishedAt never shows negative.
  useEffect(() => {
    if (!isEditMode || !editStart || !editFinishedAtRef.current) return;
    const dur = Math.floor(
      (new Date(editFinishedAtRef.current).getTime() - editStart.getTime()) / 1000
    );
    setSeconds(Math.max(0, dur));
  }, [editStart, isEditMode]);

  const formatTime = (t: number) => {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0');
    const s = (t % 60).toString().padStart(2, '0');
    return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
  };

  // Reload workout from DB — after any in-flight text-box write has landed
  const reload = useCallback(async () => {
    if (!workout) return;
    await Promise.all([...pendingWritesRef.current]);
    const updated = await dl.workouts.getById(workout.id);
    if (updated) setWorkout(updated);
  }, [workout, dl]);

  // Add exercise from search
  const handleAddExercise = useCallback(async (exercise: Exercise) => {
    if (!workout) return;
    const groupId = await dl.workouts.addGroup(workout.id, {
      id: '', groupType: 'standard', order: workout.exerciseGroups.length + 1,
      config: {}, entries: [],
    });
    const entryId = await dl.workouts.addEntry(groupId, exercise.id);
    // Prefill from the last session of this exercise (honors settings toggle).
    const prefill = await dl.workoutService.prefillSetsFor(exercise.id);
    for (const s of prefill) await dl.workouts.addSet(entryId, s);
    setExerciseCache(prev => ({ ...prev, [exercise.id]: exercise }));
    await reload();
  }, [workout, dl, reload]);

  // Finish / save workout
  const handleFinish = useCallback(async () => {
    if (!workout) return;
    await Promise.all([...pendingWritesRef.current]);
    if (workoutName !== workout.name) {
      await dl.workouts.updateName(workout.id, workoutName);
    }
    if (isEditMode) {
      // Persist an edited start time; keep the session completed.
      if (editStart) {
        const finIso = workout.finishedAt ?? editStart.toISOString();
        await dl.workouts.updateTimes(workout.id, editStart.toISOString(), finIso);
      }
    } else {
      await dl.workouts.finish(workout.id);
    }
    navigation.goBack();
  }, [workout, workoutName, dl, navigation, isEditMode, editStart]);

  // Cancel workout (delete). In edit mode, just close without deleting.
  const handleCancel = useCallback(async () => {
    if (!workout) return;
    if (isEditMode) { navigation.goBack(); return; }
    Alert.alert(t('workout.cancelTitle'), t('workout.cancelBody'), [
      { text: t('workout.keepTraining'), style: 'cancel' },
      {
        text: t('workout.deleteWorkout'), style: 'destructive',
        onPress: async () => {
          await dl.workouts.delete(workout.id);
          navigation.goBack();
        },
      },
    ]);
  }, [workout, dl, navigation, isEditMode, t]);

  // Go back without finishing — workout persists as in_progress
  const handleGoBack = useCallback(async () => {
    if (!workout) return;
    // Save the name before leaving
    if (workoutName !== workout.name) {
      await dl.workouts.updateName(workout.id, workoutName);
    }
    navigation.goBack();
  }, [workout, workoutName, dl, navigation]);

  // Add set — order is assigned by the repository (MAX+1), and assisted
  // exercises default to the "assisted" load modifier
  const handleAddSet = useCallback(async (entryId: string, exerciseId: string) => {
    const assisted = exerciseCache[exerciseId]?.isAssisted ?? false;
    await dl.workouts.addSet(entryId, {
      setType: 'working', weight: 0, weightUnit: 'kg',
      loadModifier: assisted ? 'assisted' : 'total',
      reps: null, durationSeconds: null,
      targetReps: null, rpe: null, rir: null, restSeconds: 90,
      completed: false,
    });
    await reload();
  }, [dl, reload, exerciseCache]);

  // Complete set — auto-starts the rest timer and checks for a personal record
  const handleCompleteSet = useCallback(async (
    setId: string, setType: SetType, exerciseId: string,
    weight: number, loadModifier: WorkoutSetInput['loadModifier'],
  ) => {
    // Flush pending text writes so PR check sees the final weight/reps.
    await Promise.all([...pendingWritesRef.current]);
    await dl.workouts.completeSet(setId);

    if (!isEditMode) {
      const secs = restDefaultFor(setType);
      setRestRemaining(secs);
      setRestRunning(true);
      void scheduleRestEndNotification(secs, notifText);
    }

    // PR celebration
    try {
      const isPr = await dl.workoutService.checkPersonalRecord(
        exerciseId, { setType, loadModifier, weight }, setId,
      );
      if (isPr) {
        setPrSetIds(prev => new Set(prev).add(setId));
        if (restSettings?.vibration !== false) Vibration.vibrate([0, 60, 60, 60]);
        const name = exerciseCache[exerciseId]?.name ?? t('workout.exerciseFallback');
        const msg = t('workout.prMessage', { name, weight: formatNumber(weight) });
        if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.LONG);
        else Alert.alert(t('workout.prTitle'), msg);
      }
    } catch (err) {
      console.warn('PR check failed:', err);
    }
    await reload();
  }, [dl, reload, restDefaultFor, isEditMode, restSettings, exerciseCache, t]);

  // Cycle set type: working → warmup → drop → failure → backoff → working
  const handleCycleSetType = useCallback(async (setId: string, current: SetType) => {
    await dl.workouts.updateSet(setId, { setType: nextSetType(current) });
    await reload();
  }, [dl, reload]);

  // Delete a single set
  const handleDeleteSet = useCallback(async (setId: string) => {
    await dl.workouts.removeSet(setId);
    await reload();
  }, [dl, reload]);

  // Update set from a text box. Awaits the DB write (tracked so reload()
  // can't race it), then patches local state so the summary stats refresh
  // immediately. Empty reps → null (not 0, which would zero the volume);
  // assisted weight is stored positive regardless of the typed sign.
  const handleUpdateSet = useCallback(async (
    setId: string, field: 'weight' | 'reps', value: string, assisted = false,
  ) => {
    // Period is the only decimal separator (NumberInput already turned any
    // typed comma into a period; parseDecimal accepts both to be safe).
    const trimmed = value.trim();
    const parsed = parseDecimal(trimmed);
    if (trimmed !== '' && !Number.isFinite(parsed)) return;

    let updates: Partial<WorkoutSetInput>;
    if (field === 'weight') {
      updates = { weight: trimmed === '' ? 0 : (assisted ? Math.abs(parsed) : parsed) };
    } else {
      updates = { reps: trimmed === '' ? null : Math.round(parsed) };
    }

    const write = dl.workouts.updateSet(setId, updates);
    trackWrite(write);
    await write;
    setWorkout(prev => prev && ({
      ...prev,
      exerciseGroups: prev.exerciseGroups.map(g => ({
        ...g,
        entries: g.entries.map(e => ({
          ...e,
          sets: e.sets.map(s => (s.id === setId ? { ...s, ...updates } : s)),
        })),
      })),
    }));
  }, [dl, trackWrite]);

  // Rest bar controls — each one also syncs the scheduled notification.
  const handleResetRest = useCallback(() => {
    setRestRunning(false);
    setRestRemaining(restSettings?.defaultWorkingSeconds ?? 90);
    void cancelRestEndNotification();
  }, [restSettings]);

  const handleToggleRest = useCallback(() => {
    if (restRemainingRef.current <= 0) return;
    const next = !restRunningRef.current;
    setRestRunning(next);
    if (next) {
      void scheduleRestEndNotification(restRemainingRef.current, notifText);
    } else {
      void cancelRestEndNotification();
    }
  }, []);

  const handleAdjustRest = useCallback((delta: number) => {
    const next = Math.max(0, restRemainingRef.current + delta);
    setRestRemaining(next);
    if (restRunningRef.current && next > 0) {
      void scheduleRestEndNotification(next, notifText);
    }
  }, []);

  // Remove exercise group
  const handleRemoveGroup = useCallback(async (groupId: string) => {
    Alert.alert(t('workout.removeExerciseTitle'), t('workout.removeExerciseBody'), [
      { text: t('common.keep'), style: 'cancel' },
      {
        text: t('common.remove'), style: 'destructive',
        onPress: async () => {
          await dl.workouts.removeGroup(groupId);
          setReorderingGroupId(null);
          await reload();
        },
      },
    ]);
  }, [dl, reload, t]);

  // Reorder: move group up or down
  const handleMoveGroup = useCallback(async (groupId: string, direction: 'up' | 'down') => {
    if (!workout) return;
    const groups = workout.exerciseGroups;
    const idx = groups.findIndex(g => g.id === groupId);
    if (idx === -1) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === groups.length - 1) return;

    const newOrder = groups.map(g => g.id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    [newOrder[idx], newOrder[swapIdx]] = [newOrder[swapIdx], newOrder[idx]];

    await dl.workouts.reorderGroups(workout.id, newOrder);
    await reload();
  }, [workout, dl, reload]);

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <Text style={styles.loadingText}>{t('workout.loading')}</Text>
      </View>
    );
  }

  const groupCount = workout?.exerciseGroups.length ?? 0;

  // Live summary stats (like StrengthLog's Summary card).
  // Set inclusion and per-set load follow the stats policy from settings.
  const allSets = (workout?.exerciseGroups ?? [])
    .flatMap(g => g.entries)
    .flatMap(e => e.sets);
  const doneSets = allSets.filter(s => s.completed && setCounts(s, statsPolicy));
  const exerciseCount = new Set(
    (workout?.exerciseGroups ?? []).flatMap(g => g.entries).map(e => e.exerciseId)
  ).size;
  const totalReps = doneSets.reduce((n, s) => n + (s.reps ?? 0), 0);
  const volume = doneSets.reduce((n, s) => n + setVolume(s, statsPolicy), 0);
  const heaviest = doneSets.reduce((m, s) => Math.max(m, effectiveWeight(s, statsPolicy)), 0);
  const avgWeight = doneSets.length > 0
    ? doneSets.reduce((n, s) => n + effectiveWeight(s, statsPolicy), 0) / doneSets.length : 0;

  // Muscle activation for the summary body: primary weighs 2, secondary 1,
  // for each exercise that has at least one completed working set.
  const muscleWeights = new Map<string, number>();
  const workedExercises = new Set(
    (workout?.exerciseGroups ?? [])
      .flatMap(g => g.entries)
      .filter(e => e.sets.some(s => s.completed))
      .map(e => e.exerciseId)
  );
  for (const exId of workedExercises) {
    const ex = exerciseCache[exId];
    if (!ex) continue;
    for (const m of ex.primaryMuscles) muscleWeights.set(m, (muscleWeights.get(m) ?? 0) + 3);
    for (const m of ex.secondaryMuscles) muscleWeights.set(m, (muscleWeights.get(m) ?? 0) + 1);
  }
  const workedMuscleNames = [...muscleWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => muscleName(id, locale));

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header — below status bar */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={isEditMode ? handleCancel : handleGoBack}>
          <X color={T.accent} size={22} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          {isEditMode && <Text style={styles.editingLabel}>{t('workout.editing')}</Text>}
          <Text style={styles.timer}>
            {isEditMode ? formatTime(seconds) : formatTime(seconds)}
          </Text>
        </View>
        <TouchableOpacity style={styles.headerBtn} onPress={handleFinish}>
          <Check color={T.green} size={24} />
        </TouchableOpacity>
      </View>

      {/* Editable start date/time (edit mode only) */}
      {isEditMode && editStart && (
        <TouchableOpacity style={styles.startEditRow} onPress={() => setShowStartPicker(true)}>
          <Pencil color={T.textDim} size={16} />
          <Text style={styles.startEditText}>
            {t('workout.started', { date: formatDateTime(editStart, locale, {
              weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
              hour: '2-digit', minute: '2-digit',
            }) })}
          </Text>
        </TouchableOpacity>
      )}
      {showStartPicker && editStart && (
        <DateTimePicker
          value={editStart}
          mode={Platform.OS === 'ios' ? 'datetime' : 'date'}
          onChange={(event, date) => {
            setShowStartPicker(false);
            if (event.type === 'set' && date) {
              if (Platform.OS === 'android') {
                // Android: chain a time picker after the date picker.
                const picked = new Date(date);
                setEditStart(picked);
                setTimeout(() => setShowTimePicker(true), 100);
              } else {
                setEditStart(date);
              }
            }
          }}
        />
      )}
      {showTimePicker && editStart && (
        <DateTimePicker
          value={editStart}
          mode="time"
          onChange={(event, date) => {
            setShowTimePicker(false);
            if (event.type === 'set' && date) {
              const merged = new Date(editStart);
              merged.setHours(date.getHours(), date.getMinutes());
              setEditStart(merged);
            }
          }}
        />
      )}

      {/* Workout Name */}
      <TextInput
        style={styles.workoutNameInput}
        value={workoutName}
        onChangeText={setWorkoutName}
        placeholder={t('workout.namePlaceholder')}
        placeholderTextColor="#577BC1"
      />

      <ScrollView style={styles.scrollArea} keyboardShouldPersistTaps="handled">
        {/* Summary card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryHeader}>
            <Text style={styles.summaryTitle}>{t('workout.summary')}</Text>
            <TouchableOpacity onPress={() => setSetTypeInfoOpen(true)} hitSlop={8}>
              <HelpCircle color={T.textDim} size={22} />
            </TouchableOpacity>
          </View>

          {/* Muscles worked — front + back, colored by activation */}
          {muscleWeights.size > 0 && (
            <View style={styles.summaryBodyWrap}>
              <SummaryBody weights={muscleWeights} />
              <Text style={styles.workedMuscles} numberOfLines={2}>
                {workedMuscleNames.join(' · ')}
              </Text>
            </View>
          )}
          <View style={styles.summaryGrid}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('stat.exercises')}</Text>
              <Text style={styles.summaryValue}>{exerciseCount}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('stat.sets')}</Text>
              <Text style={styles.summaryValue}>{doneSets.length}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('metric.reps')}</Text>
              <Text style={styles.summaryValue}>{totalReps}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('metric.volume')}</Text>
              <Text style={styles.summaryValue}>
                {formatInt(volume)} <Text style={styles.summaryUnit}>kg</Text>
              </Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('stat.heaviest')}</Text>
              <Text style={styles.summaryValue}>
                {formatNumber(heaviest, 1)} <Text style={styles.summaryUnit}>kg</Text>
              </Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>{t('stat.average')}</Text>
              <Text style={styles.summaryValue}>
                {formatNumber(avgWeight, 1)} <Text style={styles.summaryUnit}>kg</Text>
              </Text>
            </View>
          </View>
        </View>

        {/* Exercise Groups */}
        {workout?.exerciseGroups.map((group, groupIndex) => {
          const isReordering = reorderingGroupId === group.id;
          return (
            <Pressable
              key={group.id}
              onLongPress={() => setReorderingGroupId(
                reorderingGroupId === group.id ? null : group.id
              )}
              delayLongPress={400}
              style={[
                styles.groupCard,
                isReordering && styles.groupCardReordering,
              ]}
            >
              {group.entries.map((entry) => {
                const name = exerciseCache[entry.exerciseId]?.name ?? entry.exerciseId;
                return (
                  <View key={entry.id}>
                    {/* Exercise title row with reorder controls */}
                    <View style={styles.exerciseTitleRow}>
                      {isReordering && (
                        <View style={styles.reorderControls}>
                          <TouchableOpacity
                            onPress={() => handleMoveGroup(group.id, 'up')}
                            disabled={groupIndex === 0}
                            style={[styles.reorderBtn, groupIndex === 0 && styles.reorderBtnDisabled]}
                          >
                            <ChevronUp color={groupIndex === 0 ? '#333' : T.accent} size={20} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => handleMoveGroup(group.id, 'down')}
                            disabled={groupIndex === groupCount - 1}
                            style={[styles.reorderBtn, groupIndex === groupCount - 1 && styles.reorderBtnDisabled]}
                          >
                            <ChevronDown color={groupIndex === groupCount - 1 ? '#333' : T.accent} size={20} />
                          </TouchableOpacity>
                        </View>
                      )}
                      <Text style={[styles.exerciseTitle, isReordering && { flex: 1 }]}>
                        {name}
                      </Text>
                      {!isReordering && (
                        <TouchableOpacity
                          onPress={() => navigation.navigate('ExerciseDetail', {
                            exerciseId: entry.exerciseId,
                          })}
                          hitSlop={8}
                          style={{ marginLeft: 'auto' }}
                        >
                          <HelpCircle color={T.textDim} size={22} />
                        </TouchableOpacity>
                      )}
                      {isReordering && (
                        <View style={styles.reorderActions}>
                          <TouchableOpacity
                            onPress={() => handleRemoveGroup(group.id)}
                            style={styles.removeBtn}
                          >
                            <X color="#ff6b6b" size={18} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setReorderingGroupId(null)}
                            style={styles.doneReorderBtn}
                          >
                            <Text style={styles.doneReorderText}>{t('common.done')}</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>

                    {/* Only show sets when NOT reordering */}
                    {!isReordering && (
                      <>
                        {/* Set header */}
                        <View style={styles.setHeaderRow}>
                          <Text style={[styles.setHeaderText, { flex: 0.6 }]}>{t('workout.colSet')}</Text>
                          <Text style={styles.setHeaderText}>{t('workout.colKg')}</Text>
                          <Text style={styles.setHeaderText}>{t('workout.colReps')}</Text>
                          <Text style={[styles.setHeaderText, { flex: 0.5 }]}>✓</Text>
                          <Text style={[styles.setHeaderText, { flex: 0.4 }]} />
                        </View>

                        {/* Sets */}
                        {entry.sets.map((set) => {
                          const assisted = set.loadModifier === 'assisted';
                          const setDef = SET_TYPE_DEFS[set.setType];
                          const isPr = prSetIds.has(set.id);
                          return (
                          <View key={set.id} style={[
                            styles.setRow,
                            set.completed && styles.setRowCompleted,
                            isPr && styles.setRowPr,
                          ]}>
                            <TouchableOpacity
                              style={[styles.setTypeChip, { flex: 0.7 }]}
                              onPress={() => handleCycleSetType(set.id, set.setType)}
                              onLongPress={() => setSetTypeInfoOpen(true)}
                              delayLongPress={350}
                            >
                              {set.setType === 'working' ? (
                                <Text style={styles.setNumber}>{set.order}</Text>
                              ) : (
                                <View style={[styles.typeBadge, { backgroundColor: setDef.color }]}>
                                  <Text style={styles.typeBadgeText}>
                                    {setDef.emoji} {setTypeText(set.setType, t).label}
                                  </Text>
                                </View>
                              )}
                            </TouchableOpacity>
                            <NumberInput
                              style={styles.setInput}
                              allowNegative={assisted}
                              initialText={set.weight > 0
                                ? (assisted ? `-${set.weight}` : String(set.weight))
                                : ''}
                              placeholder="-"
                              placeholderTextColor="#577BC1"
                              onCommit={text => handleUpdateSet(set.id, 'weight', text, assisted)}
                            />
                            <NumberInput
                              style={styles.setInput}
                              kind="integer"
                              initialText={set.reps ? String(set.reps) : ''}
                              placeholder="-"
                              placeholderTextColor="#577BC1"
                              onCommit={text => handleUpdateSet(set.id, 'reps', text)}
                            />
                            <TouchableOpacity
                              style={[styles.checkBtn, set.completed && styles.checkBtnDone, { flex: 0.5 }]}
                              onPress={() => !set.completed && handleCompleteSet(
                                set.id, set.setType, entry.exerciseId, set.weight, set.loadModifier)}
                            >
                              <Check color={set.completed ? T.bg : T.textDim} size={18} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.deleteSetBtn, { flex: 0.4 }]}
                              onPress={() => handleDeleteSet(set.id)}
                              hitSlop={6}
                            >
                              <X color={T.textFaint} size={16} />
                            </TouchableOpacity>
                          </View>
                          );
                        })}

                        {/* Add set */}
                        <TouchableOpacity
                          style={styles.addSetBtn}
                          onPress={() => handleAddSet(entry.id, entry.exerciseId)}
                        >
                          <Text style={styles.addSetText}>{t('workout.addSet')}</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                );
              })}

              {/* Long press hint */}
              {!isReordering && (
                <Text style={styles.longPressHint}>{t('workout.holdToReorder')}</Text>
              )}
            </Pressable>
          );
        })}

        {/* Add Exercise Button */}
        <TouchableOpacity
          style={styles.addExerciseWidget}
          onPress={() => navigation.navigate('SearchExercise', {
            onSelect: handleAddExercise,
          })}
        >
          <Plus color={T.bg} size={24} style={{ marginRight: 10 }} />
          <Text style={styles.addExerciseText}>{t('workout.addExercise')}</Text>
        </TouchableOpacity>

        {/* Cancel button at bottom — always reachable */}
        <TouchableOpacity style={styles.cancelBtn} onPress={handleCancel}>
          <Text style={styles.cancelBtnText}>{t('workout.cancelTitle')}</Text>
        </TouchableOpacity>

        <View style={{ height: 160 }} />
      </ScrollView>

      <SetTypeInfoModal visible={setTypeInfoOpen} onClose={() => setSetTypeInfoOpen(false)} />

      {/* Rest timer bar (StrengthLog-style) — hidden while editing a past session */}
      {!isEditMode && (
      <View style={[styles.restBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TouchableOpacity
          style={styles.restRoundBtn}
          onPress={handleResetRest}
        >
          <RotateCcw color={T.text} size={20} />
        </TouchableOpacity>

        <TouchableOpacity onPress={() => handleAdjustRest(-15)} hitSlop={8}>
          <Text style={styles.restAdjust}>−15</Text>
        </TouchableOpacity>

        <Text style={styles.restTime}>
          {String(Math.floor(restRemaining / 60)).padStart(2, '0')}:
          {String(restRemaining % 60).padStart(2, '0')}
        </Text>

        <TouchableOpacity onPress={() => handleAdjustRest(15)} hitSlop={8}>
          <Text style={styles.restAdjust}>+15</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.restRoundBtn, restRunning && { backgroundColor: T.accent }]}
          onPress={handleToggleRest}
        >
          {restRunning
            ? <Pause color={T.text} size={20} />
            : <Play color={T.text} size={20} />}
        </TouchableOpacity>
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg },

  // Summary card
  summaryCard: {
    backgroundColor: T.card, borderRadius: 14, marginHorizontal: 16,
    marginTop: 6, marginBottom: 4, overflow: 'hidden',
  },
  summaryHeader: {
    backgroundColor: T.cardAlt, paddingHorizontal: 16, paddingVertical: 10,
  },
  summaryTitle: { color: T.text, fontSize: 17, fontWeight: '700' },
  summaryGrid: {
    flexDirection: 'row', flexWrap: 'wrap', padding: 14, rowGap: 14,
  },
  summaryCell: { width: '33.3%' },
  summaryLabel: { color: T.textDim, fontSize: 13 },
  summaryValue: { color: T.text, fontSize: 20, fontWeight: '700', marginTop: 2 },
  summaryUnit: { color: T.textDim, fontSize: 13, fontWeight: '400' },

  // Set row extras
  setTypeChip: { alignItems: 'center', justifyContent: 'center' },
  setNumberSpecial: { color: T.accentBar, fontWeight: '800' },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  typeBadgeText: { color: T.text, fontSize: 11, fontWeight: '700' },
  setRowPr: { borderWidth: 1.5, borderColor: T.accentBar, borderRadius: 8 },
  editingLabel: { color: T.accentBar, fontSize: 11, fontWeight: '700' },
  startEditRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingBottom: 8,
  },
  startEditText: { color: T.textDim, fontSize: 13 },
  summaryBodyWrap: { alignItems: 'center', paddingTop: 8, paddingHorizontal: 14 },
  workedMuscles: {
    color: T.textDim, fontSize: 12, textAlign: 'center', marginTop: 4,
  },
  deleteSetBtn: { alignItems: 'center', justifyContent: 'center' },

  // Rest timer bar
  restBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: T.cardAlt, paddingHorizontal: 20, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: T.border,
  },
  restRoundBtn: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: T.card,
    justifyContent: 'center', alignItems: 'center',
  },
  restAdjust: { color: T.textDim, fontSize: 15, fontWeight: '700' },
  restTime: { color: T.text, fontSize: 26, fontWeight: '800', letterSpacing: 1 },
  loadingText: { color: T.accent, textAlign: 'center', marginTop: 40, fontSize: 16 },

  // Header — properly spaced below status bar
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: T.border,
  },
  headerBtn: { paddingVertical: 8, paddingHorizontal: 4 },
  backText: { color: T.textDim, fontSize: 16, fontWeight: '600' },
  finishText: { color: T.accent, fontSize: 16, fontWeight: 'bold' },
  timer: { color: T.accent, fontSize: 22, fontWeight: 'bold', fontVariant: ['tabular-nums'] },

  // Workout name
  workoutNameInput: {
    color: '#fff', fontSize: 24, fontWeight: 'bold',
    marginHorizontal: 16, marginTop: 12, marginBottom: 8,
    paddingVertical: 6, paddingHorizontal: 4,
    borderBottomWidth: 1, borderBottomColor: T.card,
  },

  scrollArea: { flex: 1 },

  // Exercise group card
  groupCard: {
    backgroundColor: '#0d1166', marginHorizontal: 12, marginBottom: 12,
    borderRadius: 12, padding: 14, borderWidth: 2, borderColor: 'transparent',
  },
  groupCardReordering: {
    borderColor: T.accent, backgroundColor: '#141880',
  },

  // Exercise title row
  exerciseTitleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  exerciseTitle: { color: T.accent, fontSize: 17, fontWeight: 'bold', flex: 1 },

  // Reorder controls
  reorderControls: { flexDirection: 'column', marginRight: 10 },
  reorderBtn: { padding: 4 },
  reorderBtnDisabled: { opacity: 0.3 },
  reorderActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  removeBtn: { padding: 6 },
  doneReorderBtn: {
    backgroundColor: T.accent, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6,
  },
  doneReorderText: { color: T.bg, fontSize: 13, fontWeight: 'bold' },

  // Sets
  setHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, paddingHorizontal: 4 },
  setHeaderText: { color: T.textDim, fontSize: 11, fontWeight: '700', flex: 1, textAlign: 'center' },
  setRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, paddingHorizontal: 4 },
  setRowCompleted: { opacity: 0.5 },
  setNumber: { color: '#fff', fontSize: 14, fontWeight: '600', flex: 1, textAlign: 'center' },
  setInput: {
    flex: 1, minWidth: 0, backgroundColor: T.card, color: '#fff', textAlign: 'center',
    borderRadius: 6, paddingVertical: 8, marginHorizontal: 4, fontSize: 15,
  },
  checkBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  checkBtnDone: { backgroundColor: T.accent, borderRadius: 6, marginHorizontal: 4 },
  addSetBtn: { alignItems: 'center', paddingVertical: 8, marginTop: 2 },
  addSetText: { color: T.textDim, fontSize: 14, fontWeight: '600' },

  longPressHint: { color: '#333', fontSize: 11, textAlign: 'center', marginTop: 4 },

  // Add exercise
  addExerciseWidget: {
    backgroundColor: T.accent, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', marginHorizontal: 16, marginVertical: 8,
    padding: 14, borderRadius: 12,
  },
  addExerciseText: { color: T.bg, fontSize: 17, fontWeight: 'bold' },

  // Cancel
  cancelBtn: {
    marginHorizontal: 16, marginTop: 8, padding: 14, borderRadius: 12,
    borderWidth: 1, borderColor: '#ff6b6b40', alignItems: 'center',
  },
  cancelBtnText: { color: T.accent, fontSize: 15 },
});

import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, FlatList, TouchableOpacity,
  RefreshControl, Alert, Modal, Pressable, Platform, ToastAndroid,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MoreVertical, ChevronDown, Settings as SettingsIcon, Share2, Trash2, X, CheckCircle2, Circle } from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import VolumeChart, { type ChartMetric } from '../components/VolumeChart';
import MuscleHeatmapView from '../components/MuscleHeatmapView';
import PeriodSelector from '../components/PeriodSelector';
import { T, periodToRange, type PeriodKey } from '../src/ui/theme';
import { MUSCLE_GROUPS } from '../src/domain/taxonomy';
import { DEFAULT_STATS_POLICY, type StatsPolicy } from '../src/domain/stats';
import type { WorkoutSummary, Workout, MuscleIntensity, TimeSeriesPoint } from '../src/types';
import { useI18n } from '../src/providers/I18nProvider';
import { formatInt, formatNumber, weekdayShort } from '../src/i18n/format';
import { muscleGroupName } from '../src/i18n/taxonomyNames';
import type { Locale } from '../src/i18n/locales';
import type { StringKey } from '../src/i18n/translate';

interface OverviewTotals {
  workouts: number; sets: number; reps: number;
  heaviest: number; volume: number; minutes: number;
}

const METRICS: { key: ChartMetric; label: StringKey; color: string }[] = [
  { key: 'volumeKg', label: 'metric.volume', color: T.cVolume },
  { key: 'durationMinutes', label: 'metric.time', color: T.cTime },
  { key: 'totalReps', label: 'metric.reps', color: T.cReps },
];

export default function HomeScreen() {
  const dl = useDataLayer();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();

  const [userName, setUserName] = useState('');
  const [summaries, setSummaries] = useState<WorkoutSummary[]>([]);
  const [activeWorkout, setActiveWorkout] = useState<Workout | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Carousel multi-select (long-press to enter)
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [statsPolicy, setStatsPolicy] = useState<StatsPolicy>(DEFAULT_STATS_POLICY);

  // Overview state
  const [overviewPeriod, setOverviewPeriod] = useState<PeriodKey>('7d');
  const [metric, setMetric] = useState<ChartMetric>('volumeKg');
  const [scopeGroupId, setScopeGroupId] = useState<string | null>(null); // null = entire body
  const [scopeOpen, setScopeOpen] = useState(false);
  const [series, setSeries] = useState<TimeSeriesPoint[]>([]);
  const [totals, setTotals] = useState<OverviewTotals>({
    workouts: 0, sets: 0, reps: 0, heaviest: 0, volume: 0, minutes: 0,
  });

  // Muscles worked state
  const [musclesPeriod, setMusclesPeriod] = useState<PeriodKey>('7d');
  const [heatmapData, setHeatmapData] = useState<MuscleIntensity[]>([]);

  // -- Loaders -----------------------------------------------------------------

  const loadCore = useCallback(async () => {
    try {
      const settings = await dl.settings.getAll();
      setUserName(settings.user.name);
      const policy = { ...settings.stats, bodyweightKg: settings.user.bodyweightKg };
      setStatsPolicy(policy);
      setSummaries(await dl.workouts.getSummaries(20, policy));
      const inProgress = await dl.workouts.getByStatus('in_progress');
      setActiveWorkout(inProgress.length > 0 ? inProgress[0] : null);
    } catch (err) {
      console.error('Failed to load home data:', err);
    }
  }, [dl, locale]);

  const loadOverview = useCallback(async () => {
    try {
      const range = periodToRange(overviewPeriod);
      const result = scopeGroupId
        ? await dl.visualization.getVolumeOverTime(range, 'muscle_group', scopeGroupId, statsPolicy)
        : await dl.visualization.getVolumeOverTime(range, 'full_body', undefined, statsPolicy);
      const s = result[0]?.series ?? [];
      setSeries(s);
      setTotals({
        workouts: s.reduce((n, p) => n + p.workoutCount, 0),
        sets: s.reduce((n, p) => n + p.sets, 0),
        reps: s.reduce((n, p) => n + p.totalReps, 0),
        heaviest: s.reduce((m, p) => Math.max(m, p.heaviestWeightKg), 0),
        volume: s.reduce((n, p) => n + p.volumeKg, 0),
        minutes: s.reduce((n, p) => n + p.durationMinutes, 0),
      });
    } catch (err) {
      console.error('Failed to load overview:', err);
    }
  }, [dl, overviewPeriod, scopeGroupId, statsPolicy]);

  const loadMuscles = useCallback(async () => {
    try {
      setHeatmapData(await dl.visualization.getHeatmapData(periodToRange(musclesPeriod), statsPolicy));
    } catch (err) {
      console.error('Failed to load heatmap:', err);
    }
  }, [dl, musclesPeriod, statsPolicy]);

  useEffect(() => { loadCore(); }, [loadCore]);
  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { loadMuscles(); }, [loadMuscles]);
  useEffect(() => navigation.addListener('focus', () => {
    loadCore(); loadOverview(); loadMuscles();
  }), [navigation, loadCore, loadOverview, loadMuscles]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadCore(), loadOverview(), loadMuscles()]);
    setRefreshing(false);
  }, [loadCore, loadOverview, loadMuscles]);

  // -- Carousel card actions --------------------------------------------------

  const startFromWorkout = useCallback(async (summary: WorkoutSummary) => {
    const inProgress = await dl.workouts.getByStatus('in_progress');
    if (inProgress.length > 0) {
      Alert.alert(t('common.workoutInProgressTitle'), t('common.workoutInProgressBody'));
      return;
    }
    await dl.workoutService.cloneFromPast(summary.id);
    navigation.navigate('ActiveWorkout');
  }, [dl, navigation, t]);

  const deleteWorkout = useCallback((summary: WorkoutSummary) => {
    Alert.alert(
      t('home.deleteWorkoutTitle'),
      t('home.deleteWorkoutBody', { name: summary.name }),
      [
        { text: t('common.keep'), style: 'cancel' },
        {
          text: t('common.delete'), style: 'destructive',
          onPress: async () => {
            await dl.workouts.delete(summary.id);
            await Promise.all([loadCore(), loadOverview(), loadMuscles()]);
          },
        },
      ],
    );
  }, [dl, loadCore, loadOverview, loadMuscles, t]);

  const editSession = useCallback((summary: WorkoutSummary) => {
    navigation.navigate('EditSession', { editWorkoutId: summary.id });
  }, [navigation]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const enterSelect = useCallback((id: string) => {
    setSelectMode(true);
    setSelectedIds(new Set([id]));
  }, []);

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  const shareSelected = useCallback(async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    try {
      const envelope = await dl.exportService.exportWorkoutsByIds(ids);
      const file = new File(Paths.cache, `weaknessamnesia-workouts-${Date.now()}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(envelope, null, 2));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
      } else {
        const msg = t('home.savedWorkouts', { count: ids.length, path: file.uri });
        Platform.OS === 'android' ? ToastAndroid.show(msg, ToastAndroid.LONG) : Alert.alert(t('common.saved'), msg);
      }
      exitSelect();
    } catch (err) {
      Alert.alert(t('home.shareFailed'), String(err));
    }
  }, [selectedIds, dl, exitSelect, t]);

  const deleteSelected = useCallback(() => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    Alert.alert(
      t('home.deleteSelectedTitle', { count: ids.length }),
      t('home.deleteSelectedBody'),
      [
        { text: t('common.keep'), style: 'cancel' },
        {
          text: t('common.delete'), style: 'destructive',
          onPress: async () => {
            for (const id of ids) await dl.workouts.delete(id);
            exitSelect();
            await Promise.all([loadCore(), loadOverview(), loadMuscles()]);
          },
        },
      ],
    );
  }, [selectedIds, dl, exitSelect, loadCore, loadOverview, loadMuscles, t]);

  const showCardMenu = useCallback((summary: WorkoutSummary) => {
    Alert.alert(summary.name, formatCardDate(summary.startedAt, locale), [
      { text: t('home.menuStartFrom'), onPress: () => startFromWorkout(summary) },
      { text: t('home.menuEdit'), onPress: () => editSession(summary) },
      { text: t('home.menuShare'), onPress: () => enterSelect(summary.id) },
      { text: t('common.delete'), style: 'destructive', onPress: () => deleteWorkout(summary) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }, [startFromWorkout, deleteWorkout, editSession, enterSelect, t, locale]);

  // -- Rendering -----------------------------------------------------------------

  const renderHistoryCard = ({ item }: { item: WorkoutSummary }) => {
    const selected = selectedIds.has(item.id);
    return (
      <Pressable
        style={[styles.card, selectMode && selected && styles.cardSelected]}
        onLongPress={() => !selectMode && enterSelect(item.id)}
        delayLongPress={350}
        onPress={() => { if (selectMode) toggleSelect(item.id); }}
      >
        <View style={styles.cardAccent} />
        <View style={styles.cardBody}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardDate}>{formatCardDate(item.startedAt, locale)}</Text>
            {selectMode ? (
              selected
                ? <CheckCircle2 color={T.accent} size={22} />
                : <Circle color={T.textDim} size={22} />
            ) : (
              <TouchableOpacity onPress={() => showCardMenu(item)} hitSlop={10}>
                <MoreVertical color={T.textDim} size={20} />
              </TouchableOpacity>
            )}
          </View>
          <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
          <Text style={styles.cardExercises} numberOfLines={3}>
            {item.exerciseNames.join(', ') || t('common.noExercises')}
          </Text>
          <Text style={styles.cardStats}>
            {item.durationMinutes} min · {formatInt(item.totalVolumeKg)} kg
          </Text>
        </View>
      </Pressable>
    );
  };

  const scopeLabel = scopeGroupId
    ? muscleGroupName(scopeGroupId, locale)
    : t('home.entireBody');

  const legend: { label: string; value: string; color: string }[] = [
    { label: t('stat.workouts'), value: formatInt(totals.workouts), color: T.cWorkouts },
    { label: t('metric.volume'), value: `${formatInt(totals.volume)} kg`, color: T.cVolume },
    { label: t('metric.reps'), value: formatInt(totals.reps), color: T.cReps },
    { label: t('stat.sets'), value: formatInt(totals.sets), color: T.cSets },
    { label: t('stat.heaviest'), value: `${formatNumber(totals.heaviest, 1)} kg`, color: T.cHeaviest },
    { label: t('metric.time'), value: formatHours(totals.minutes), color: T.cTime },
  ];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 120 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={T.accent} />
      }
    >
      {/* Greeting */}
      <View style={styles.greetingRow}>
        <Text style={styles.greeting}>
          {userName ? t('home.welcomeName', { name: userName }) : t('home.welcome')}
        </Text>
        <TouchableOpacity
          style={styles.settingsBtn}
          onPress={() => navigation.navigate('SettingsTab')}
        >
          <SettingsIcon color={T.text} size={20} />
        </TouchableOpacity>
      </View>

      {/* Resume banner */}
      {activeWorkout && (
        <TouchableOpacity
          style={styles.resumeBanner}
          onPress={() => navigation.navigate('ActiveWorkout')}
        >
          <Text style={styles.resumeText}>{t('home.resume', { name: activeWorkout.name })}</Text>
        </TouchableOpacity>
      )}

      {/* My latest workouts */}
      {selectMode ? (
        <View style={styles.selectBar}>
          <TouchableOpacity onPress={exitSelect} hitSlop={8} style={styles.selectBarBtn}>
            <X color={T.text} size={20} />
          </TouchableOpacity>
          <Text style={styles.selectBarText}>{t('home.selected', { count: selectedIds.size })}</Text>
          <TouchableOpacity
            onPress={deleteSelected}
            disabled={selectedIds.size === 0}
            style={[styles.selectDeleteBtn, selectedIds.size === 0 && { opacity: 0.4 }]}
          >
            <Trash2 color={T.text} size={16} />
            <Text style={styles.selectShareText}>{t('common.delete')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={shareSelected}
            disabled={selectedIds.size === 0}
            style={[styles.selectShareBtn, selectedIds.size === 0 && { opacity: 0.4 }]}
          >
            <Share2 color={T.text} size={16} />
            <Text style={styles.selectShareText}>{t('home.shareJson')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={styles.sectionTitle}>{t('home.latestWorkouts')}</Text>
      )}
      {summaries.length > 0 ? (
        <FlatList
          horizontal
          data={summaries}
          extraData={{ selectMode, selectedIds }}
          keyExtractor={i => i.id}
          renderItem={renderHistoryCard}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
          removeClippedSubviews={false}
        />
      ) : (
        <Text style={styles.emptyText}>{t('home.empty')}</Text>
      )}

      {/* Overview */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>{t('home.overview')}</Text>
        <PeriodSelector value={overviewPeriod} onChange={setOverviewPeriod} />
      </View>
      <View style={styles.panel}>
        {/* Scope + metric selectors */}
        <View style={styles.selectorRow}>
          <TouchableOpacity style={styles.scopeBtn} onPress={() => setScopeOpen(true)}>
            <Text style={styles.scopeBtnText}>{scopeLabel}</Text>
            <ChevronDown color={T.textDim} size={16} />
          </TouchableOpacity>
          <View style={styles.metricRow}>
            {METRICS.map(m => (
              <TouchableOpacity
                key={m.key}
                style={[styles.metricChip, metric === m.key && { backgroundColor: m.color }]}
                onPress={() => setMetric(m.key)}
              >
                <Text style={[
                  styles.metricChipText,
                  metric === m.key && styles.metricChipTextActive,
                ]}>
                  {t(m.label)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <VolumeChart
          data={series}
          metric={metric}
          color={METRICS.find(m => m.key === metric)!.color}
        />

        {/* Legend with totals */}
        <View style={styles.legendGrid}>
          {legend.map(l => (
            <View key={l.label} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: l.color }]} />
              <Text style={styles.legendText}>
                {l.label}: <Text style={styles.legendValue}>{l.value}</Text>
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Muscles worked */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>{t('home.musclesWorked')}</Text>
        <PeriodSelector value={musclesPeriod} onChange={setMusclesPeriod} />
      </View>
      <View style={styles.panel}>
        <MuscleHeatmapView data={heatmapData} />
      </View>

      {/* Scope picker modal */}
      <Modal visible={scopeOpen} transparent animationType="fade" onRequestClose={() => setScopeOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setScopeOpen(false)}>
          <View style={styles.modalMenu}>
            <ScrollView>
              <TouchableOpacity
                style={styles.modalOption}
                onPress={() => { setScopeGroupId(null); setScopeOpen(false); }}
              >
                <Text style={[styles.modalOptionText, !scopeGroupId && styles.modalOptionActive]}>
                  {t('home.entireBody')}
                </Text>
              </TouchableOpacity>
              {MUSCLE_GROUPS.map(g => (
                <TouchableOpacity
                  key={g.id}
                  style={styles.modalOption}
                  onPress={() => { setScopeGroupId(g.id); setScopeOpen(false); }}
                >
                  <Text style={[
                    styles.modalOptionText,
                    scopeGroupId === g.id && styles.modalOptionActive,
                  ]}>
                    {muscleGroupName(g.id, locale)}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

/** "Sat, 2026-10-18" / "Sáb, 2026-10-18" — weekday in the app language, ISO date. */
function formatCardDate(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const day = weekdayShort(d, locale);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${day}, ${y}-${m}-${dd}`;
}

function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} h`;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg },
  greetingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, marginBottom: 16,
  },
  greeting: { color: T.text, fontSize: 26, fontWeight: '800' },
  settingsBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: T.cardAlt,
    justifyContent: 'center', alignItems: 'center',
  },

  resumeBanner: {
    backgroundColor: T.accent, marginHorizontal: 16, marginBottom: 16,
    borderRadius: 14, paddingVertical: 14, alignItems: 'center',
  },
  resumeText: { color: T.text, fontSize: 16, fontWeight: '700' },

  sectionTitle: {
    color: T.text, fontSize: 20, fontWeight: '700',
    paddingHorizontal: 16, marginBottom: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 28, paddingRight: 16, marginBottom: 4,
  },
  emptyText: { color: T.textDim, paddingHorizontal: 16, lineHeight: 21 },

  // Carousel card
  card: {
    flexDirection: 'row', width: 300, backgroundColor: T.card,
    borderRadius: 14, overflow: 'hidden',
  },
  cardSelected: { borderWidth: 2, borderColor: T.accent },
  cardAccent: { width: 6, backgroundColor: T.accentBar },
  selectBar: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 16, marginBottom: 12,
  },
  selectBarBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: T.cardAlt,
    justifyContent: 'center', alignItems: 'center',
  },
  selectBarText: { color: T.text, fontSize: 16, fontWeight: '700', flex: 1 },
  selectDeleteBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: T.cardAlt, borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: T.accent,
  },
  selectShareBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: T.accent, borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 10,
  },
  selectShareText: { color: T.text, fontSize: 14, fontWeight: '700' },
  cardBody: { flex: 1, padding: 14 },
  cardHeaderRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  cardDate: { color: T.text, fontSize: 18, fontWeight: '800' },
  cardTitle: { color: T.text, fontSize: 15, marginTop: 8, fontWeight: '600' },
  cardExercises: { color: T.textDim, fontSize: 13, marginTop: 6, lineHeight: 18 },
  cardStats: { color: T.textFaint, fontSize: 12, marginTop: 8 },

  // Panels
  panel: {
    backgroundColor: T.card, borderRadius: 16,
    marginHorizontal: 16, padding: 14,
  },
  selectorRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8,
  },
  scopeBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: T.cardAlt, borderRadius: 16,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  scopeBtnText: { color: T.text, fontSize: 13, fontWeight: '600' },
  metricRow: { flexDirection: 'row', gap: 6 },
  metricChip: {
    backgroundColor: T.cardAlt, borderRadius: 14,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  metricChipText: { color: T.textDim, fontSize: 12, fontWeight: '600' },
  metricChipTextActive: { color: T.bg },

  legendGrid: {
    flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, rowGap: 10,
  },
  legendItem: {
    flexDirection: 'row', alignItems: 'center', width: '50%', gap: 8,
  },
  legendDot: { width: 12, height: 12, borderRadius: 6 },
  legendText: { color: T.textDim, fontSize: 13 },
  legendValue: { color: T.text, fontWeight: '700' },

  modalBackdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center', paddingHorizontal: 40,
  },
  modalMenu: {
    backgroundColor: T.cardAlt, borderRadius: 16,
    paddingVertical: 8, maxHeight: 480,
  },
  modalOption: { paddingVertical: 14, paddingHorizontal: 24 },
  modalOptionText: { color: T.text, fontSize: 16 },
  modalOptionActive: { color: T.accent, fontWeight: '700' },
});

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput,
  TouchableOpacity, Switch, Alert, ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import type { Gender, UserProfile, RestTimerSettings, StatsSettings, WorkoutPrefs, PrLookback } from '../src/types';
import { useI18n } from '../src/providers/I18nProvider';
import type { StringKey } from '../src/i18n/translate';
import { LOCALES, LOCALE_NATIVE_NAME, type LocalePreference } from '../src/i18n/locales';
import { formatDate, parseDecimal } from '../src/i18n/format';
import NumberInput from '../components/NumberInput';
import { BackupRestoreService } from '../src/services/BackupRestoreService';

const GENDERS: { id: Gender; label: StringKey | null }[] = [
  { id: 'male', label: 'gender.male' },
  { id: 'female', label: 'gender.female' },
  { id: 'other', label: 'gender.other' },
  { id: 'unspecified', label: null }, // shown as "—"
];

export default function SettingsScreen() {
  const dl = useDataLayer();
  const insets = useSafeAreaInsets();
  const { t, locale, preference, setPreference } = useI18n();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [rest, setRest] = useState<RestTimerSettings | null>(null);
  const [stats, setStats] = useState<StatsSettings | null>(null);
  const [prefs, setPrefs] = useState<WorkoutPrefs | null>(null);
  const [showPrDatePicker, setShowPrDatePicker] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSettings = useCallback(async () => {
    const settings = await dl.settings.getAll();
    setUser(settings.user);
    setRest(settings.restTimer);
    setStats(settings.stats);
    setPrefs(settings.workoutPrefs);
  }, [dl]);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const saveUser = useCallback(async (updates: Partial<UserProfile>) => {
    const updated = await dl.settings.updateUser(updates);
    setUser(updated);
  }, [dl]);

  const saveRest = useCallback(async (updates: Partial<RestTimerSettings>) => {
    const updated = await dl.settings.updateRestTimer(updates);
    setRest(updated);
  }, [dl]);

  const savePrefs = useCallback(async (updates: Partial<WorkoutPrefs>) => {
    const updated = await dl.settings.updateWorkoutPrefs(updates);
    setPrefs(updated);
  }, [dl]);

  const saveStats = useCallback(async (updates: Partial<StatsSettings>) => {
    const updated = await dl.settings.updateStats(updates);
    setStats(updated);
    // Statistics are computed live at query time — nothing to recompute,
    // every screen reflects the change on its next load.
    showToast(t('settings.statsUpdated'));
  }, [dl, showToast, t]);

  // -- Export ----------------------------------------------------------------

  const shareText = useCallback(async (filename: string, content: string, mime: string) => {
    const file = new File(Paths.cache, filename);
    if (file.exists) file.delete();
    file.create();
    file.write(content);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: mime });
    } else {
      Alert.alert(t('common.saved'), t('settings.savedTo', { path: file.uri }));
    }
  }, [t]);

  const exportCsv = useCallback(async () => {
    setBusy('csv');
    try {
      const rows = await dl.exportService.toCsvRows();
      if (rows.length === 0) {
        Alert.alert(t('settings.nothingTitle'), t('settings.nothingBody'));
        return;
      }
      const csv = dl.exportService.csvRowsToString(rows);
      const date = new Date().toISOString().split('T')[0];
      await shareText(`weaknessamnesia-sets-${date}.csv`, csv, 'text/csv');
    } catch (err) {
      Alert.alert(t('settings.exportFailed'), String(err));
    } finally {
      setBusy(null);
    }
  }, [dl, shareText, t]);

  const exportJson = useCallback(async () => {
    setBusy('json');
    try {
      const backup = await dl.exportService.fullBackup();
      const date = new Date().toISOString().split('T')[0];
      await shareText(
        `weaknessamnesia-backup-${date}.json`,
        JSON.stringify(backup, null, 2),
        'application/json',
      );
    } catch (err) {
      Alert.alert(t('settings.exportFailed'), String(err));
    } finally {
      setBusy(null);
    }
  }, [dl, shareText, t]);

  // -- StrengthLog import -------------------------------------------------------

  const importWorkoutJson = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'text/plain', '*/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    setBusy('workoutJson');
    try {
      const text = await new File(picked.assets[0].uri).text();
      const envelope = JSON.parse(text);
      const report = await dl.workoutImport.importAsTemplates(envelope);
      const created = report.exercisesCreated.length > 0
        ? `\n\n${t('settings.newExercises')}\n• ${report.exercisesCreated.join('\n• ')}`
        : '';
      Alert.alert(
        t('settings.importComplete'),
        t('settings.importTemplates', { count: report.templatesCreated }) +
        '\n' + t('settings.importMatched', {
          matched: report.exercisesReused, created: report.exercisesCreated.length,
        }) +
        created +
        (report.warnings.length > 0 ? `\n\n⚠️ ${report.warnings.join('\n')}` : ''),
      );
    } catch (err) {
      Alert.alert(t('settings.importFailed'), t('settings.notWorkoutJson') + '\n\n' + String(err));
    } finally {
      setBusy(null);
    }
  }, [dl, t]);

  const importStrengthLog = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || picked.assets.length === 0) return;

    setBusy('import');
    try {
      const csvText = await new File(picked.assets[0].uri).text();
      const report = await dl.strengthLogImport.importCsv(csvText);
      const created = report.exercisesCreated.length > 0
        ? `\n\n${t('settings.newExercisesSL')}\n• ${report.exercisesCreated.join('\n• ')}`
        : '';
      Alert.alert(
        t('settings.importComplete'),
        t('settings.slImported', { sessions: report.sessionsImported, sets: report.setsImported }) +
        (report.sessionsSkipped > 0 ? '\n' + t('settings.slSkipped', { count: report.sessionsSkipped }) : '') +
        created +
        (report.warnings.length > 0 ? `\n\n⚠️ ${report.warnings.join('\n')}` : ''),
      );
    } catch (err) {
      Alert.alert(t('settings.importFailed'), String(err));
    } finally {
      setBusy(null);
    }
  }, [dl, t]);

  // -- Restore from this app's own backup (JSON) or sets export (CSV) ------------
  // One button for every format: the file is recognized by its content, and a
  // StrengthLog CSV picked here is routed to the StrengthLog import.
  const restoreBackup = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || picked.assets.length === 0) return;

    setBusy('restore');
    try {
      const text = await new File(picked.assets[0].uri).text();
      const format = BackupRestoreService.detectFormat(text);
      if (format === 'strengthlog-csv') {
        setBusy(null);
        const report = await dl.strengthLogImport.importCsv(text);
        Alert.alert(
          t('settings.importComplete'),
          t('settings.slImported', { sessions: report.sessionsImported, sets: report.setsImported }) +
          (report.sessionsSkipped > 0 ? '\n' + t('settings.slSkipped', { count: report.sessionsSkipped }) : '') +
          (report.warnings.length > 0 ? `\n\n⚠️ ${report.warnings.join('\n')}` : ''),
        );
        return;
      }
      if (format === 'unknown') {
        Alert.alert(t('settings.restoreFailed'), t('settings.notBackupFile'));
        return;
      }
      const report = format === 'backup-json'
        ? await dl.backupRestore.restoreJson(JSON.parse(text.replace(/^\uFEFF/, '')))
        : await dl.backupRestore.restoreCsv(text);

      if (report.language && report.language !== preference) await setPreference(report.language);
      await loadSettings();

      const lines = [
        t('restore.workouts', { restored: report.workoutsRestored, skipped: report.workoutsSkipped }),
        t('restore.sets', { count: report.setsRestored }),
      ];
      if (report.templatesRestored > 0) lines.push(t('restore.templates', { count: report.templatesRestored }));
      if (report.workoutsInProgress > 0) lines.push(t('restore.inProgress', { count: report.workoutsInProgress }));
      if (report.settingsRestored) lines.push(t('restore.settings'));
      if (report.exercisesCreated.length > 0) {
        lines.push('', t('restore.exercisesCreated'), ...report.exercisesCreated.map(n => `• ${n}`));
      }
      if (report.warnings.length > 0) lines.push('', `⚠️ ${report.warnings.join('\n')}`);
      Alert.alert(t('settings.restoreComplete'), lines.join('\n'));
    } catch (err) {
      Alert.alert(t('settings.restoreFailed'), String(err));
    } finally {
      setBusy(null);
    }
  }, [dl, t, preference, setPreference, loadSettings]);

  if (!user || !rest || !stats || !prefs) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 20 }]}>
        <ActivityIndicator color={T.accent} />
      </View>
    );
  }

  // Seconds are whole numbers; body weight may have decimals (period only —
  // a typed comma is converted as you type).
  const numberField = (
    label: string, value: number, onDone: (n: number) => void, suffix = 's',
  ) => (
    <View style={styles.fieldRow} key={label}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.fieldInputWrap}>
        <NumberInput
          style={styles.fieldInput}
          kind={suffix === 's' ? 'integer' : 'decimal'}
          initialText={String(value)}
          onCommit={text => {
            const n = parseDecimal(text);
            if (Number.isFinite(n) && n >= 0) onDone(n);
          }}
        />
        <Text style={styles.fieldSuffix}>{suffix}</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: 120 }}
    >
      <Text style={styles.screenTitle}>{t('settings.title')}</Text>

      {/* -- You ------------------------------------------------------------ */}
      <Text style={styles.sectionTitle}>{t('settings.you')}</Text>
      <View style={styles.card}>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.name')}</Text>
          <TextInput
            style={[styles.fieldInput, { minWidth: 140, textAlign: 'right' }]}
            defaultValue={user.name}
            placeholder={t('settings.namePlaceholder')}
            placeholderTextColor={T.textFaint}
            onEndEditing={e => saveUser({ name: e.nativeEvent.text.trim() })}
          />
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.gender')}</Text>
          <View style={styles.genderRow}>
            {GENDERS.map(g => (
              <TouchableOpacity
                key={g.id}
                style={[styles.genderChip, user.gender === g.id && styles.genderChipActive]}
                onPress={() => saveUser({ gender: g.id })}
              >
                <Text style={[
                  styles.genderChipText,
                  user.gender === g.id && styles.genderChipTextActive,
                ]}>
                  {g.label ? t(g.label) : '—'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        {numberField(t('settings.bodyweight'), user.bodyweightKg,
          n => saveUser({ bodyweightKg: n }), 'kg')}
      </View>

      {/* -- Language --------------------------------------------------------- */}
      <Text style={styles.sectionTitle}>{t('settings.language')}</Text>
      <View style={styles.card}>
        <View style={styles.prChipRow}>
          {(['auto', ...LOCALES] as LocalePreference[]).map(p => (
            <TouchableOpacity
              key={p}
              style={[styles.prChip, preference === p && styles.prChipActive]}
              onPress={() => { if (p !== preference) void setPreference(p); }}
            >
              <Text style={[styles.prChipText, preference === p && styles.prChipTextActive]}>
                {p === 'auto' ? t('settings.languageAuto') : LOCALE_NATIVE_NAME[p]}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.conventionText}>{t('settings.languageHint')}</Text>
      </View>

      {/* -- Rest timer ------------------------------------------------------- */}
      <Text style={styles.sectionTitle}>{t('settings.restTimer')}</Text>
      <View style={styles.card}>
        {numberField(t('settings.warmupSets'), rest.defaultWarmupSeconds,
          n => saveRest({ defaultWarmupSeconds: Math.round(n) }))}
        {numberField(t('settings.workingSets'), rest.defaultWorkingSeconds,
          n => saveRest({ defaultWorkingSeconds: Math.round(n) }))}
        {numberField(t('settings.dropSets'), rest.defaultDropSeconds,
          n => saveRest({ defaultDropSeconds: Math.round(n) }))}
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.vibrate')}</Text>
          <Switch
            value={rest.vibration}
            onValueChange={v => saveRest({ vibration: v })}
            trackColor={{ true: T.accent, false: T.border }}
            thumbColor={T.text}
          />
        </View>
      </View>

      {/* -- Workout -------------------------------------------------------- */}
      <Text style={styles.sectionTitle}>{t('settings.workout')}</Text>
      <View style={styles.card}>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.prefill')}</Text>
          <Switch
            value={prefs.prefillLastSession}
            onValueChange={v => savePrefs({ prefillLastSession: v })}
            trackColor={{ true: T.accent, false: T.border }}
            thumbColor={T.text}
          />
        </View>
        <Text style={styles.conventionText}>{t('settings.prefillHint')}</Text>

        <Text style={[styles.fieldLabel, { marginTop: 14, marginBottom: 8 }]}>
          {t('settings.prWindow')}
        </Text>
        <Text style={styles.conventionText}>{t('settings.prWindowHint')}</Text>
        <View style={styles.prChipRow}>
          {([
            ['3m', 'pr.3m'], ['6m', 'pr.6m'], ['12m', 'pr.12m'],
            ['all', 'pr.all'], ['since', 'pr.since'],
          ] as [PrLookback, StringKey][]).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.prChip, prefs.prLookback === key && styles.prChipActive]}
              onPress={() => {
                if (key === 'since' && !prefs.prSinceDate) {
                  savePrefs({ prLookback: 'since', prSinceDate: new Date().toISOString() });
                } else {
                  savePrefs({ prLookback: key });
                }
              }}
            >
              <Text style={[
                styles.prChipText,
                prefs.prLookback === key && styles.prChipTextActive,
              ]}>
                {t(label)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {prefs.prLookback === 'since' && (
          <TouchableOpacity onPress={() => setShowPrDatePicker(true)}>
            <Text style={styles.prSinceText}>
              {t('settings.since', {
                date: prefs.prSinceDate
                  ? formatDate(new Date(prefs.prSinceDate), locale,
                      { year: 'numeric', month: 'short', day: 'numeric' })
                  : t('settings.pickDate'),
              })}
            </Text>
          </TouchableOpacity>
        )}
        {showPrDatePicker && (
          <DateTimePicker
            value={prefs.prSinceDate ? new Date(prefs.prSinceDate) : new Date()}
            mode="date"
            onChange={(event, date) => {
              setShowPrDatePicker(false);
              if (event.type === 'set' && date) {
                savePrefs({ prSinceDate: date.toISOString() });
              }
            }}
          />
        )}
      </View>

      {/* -- Statistics ------------------------------------------------------ */}
      <Text style={styles.sectionTitle}>{t('settings.statistics')}</Text>
      <View style={styles.card}>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.countWarmup')}</Text>
          <Switch
            value={stats.countWarmupSets}
            onValueChange={v => saveStats({ countWarmupSets: v })}
            trackColor={{ true: T.accent, false: T.border }}
            thumbColor={T.text}
          />
        </View>
        <Text style={styles.conventionText}>{t('settings.countWarmupHint')}</Text>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t('settings.countBw')}</Text>
          <Switch
            value={stats.countBodyweightVolume}
            onValueChange={v => saveStats({ countBodyweightVolume: v })}
            trackColor={{ true: T.accent, false: T.border }}
            thumbColor={T.text}
          />
        </View>
        <Text style={styles.conventionText}>{t('settings.countBwHint')}</Text>
      </View>

      {/* -- Data ----------------------------------------------------------- */}
      <Text style={styles.sectionTitle}>{t('settings.yourData')}</Text>
      <View style={styles.card}>
        <TouchableOpacity
          style={styles.actionBtn} onPress={exportCsv} disabled={busy !== null}
        >
          {busy === 'csv'
            ? <ActivityIndicator color={T.text} />
            : <Text style={styles.actionBtnText}>{t('settings.exportCsv')}</Text>}
        </TouchableOpacity>
        <Text style={styles.conventionText}>{t('settings.csvConventions')}</Text>

        <TouchableOpacity
          style={styles.actionBtn} onPress={exportJson} disabled={busy !== null}
        >
          {busy === 'json'
            ? <ActivityIndicator color={T.text} />
            : <Text style={styles.actionBtnText}>{t('settings.exportJson')}</Text>}
        </TouchableOpacity>
        <Text style={styles.conventionText}>{t('settings.jsonConventions')}</Text>

        <TouchableOpacity
          style={[styles.actionBtn, styles.importBtn]}
          onPress={restoreBackup}
          disabled={busy !== null}
        >
          {busy === 'restore'
            ? <ActivityIndicator color={T.text} />
            : <Text style={styles.actionBtnText}>{t('settings.restore')}</Text>}
        </TouchableOpacity>
        <Text style={styles.conventionText}>{t('settings.restoreHint')}</Text>

        <TouchableOpacity
          style={[styles.actionBtn, styles.importBtn]}
          onPress={importStrengthLog}
          disabled={busy !== null}
        >
          {busy === 'import'
            ? <ActivityIndicator color={T.text} />
            : <Text style={styles.actionBtnText}>{t('settings.importSL')}</Text>}
        </TouchableOpacity>
        <Text style={styles.conventionText}>{t('settings.importSLHint')}</Text>

        <TouchableOpacity
          style={[styles.actionBtn, styles.importBtn]}
          onPress={importWorkoutJson}
          disabled={busy !== null}
        >
          {busy === 'workoutJson'
            ? <ActivityIndicator color={T.text} />
            : <Text style={styles.actionBtnText}>{t('settings.importWorkout')}</Text>}
        </TouchableOpacity>
        <Text style={styles.conventionText}>{t('settings.importWorkoutHint')}</Text>
      </View>
    </ScrollView>

    {/* Toast — brief confirmation (e.g. statistics setting changed) */}
    {toast && (
      <View style={[styles.toast, { bottom: Math.max(insets.bottom, 16) + 8 }]}>
        <Text style={styles.toastText}>{toast}</Text>
      </View>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg, paddingHorizontal: 16 },
  screenTitle: { color: T.text, fontSize: 28, fontWeight: '800', marginBottom: 6 },
  sectionTitle: {
    color: T.text, fontSize: 18, fontWeight: '700',
    marginTop: 24, marginBottom: 10,
  },
  card: { backgroundColor: T.card, borderRadius: 16, padding: 16, gap: 14 },
  fieldRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', minHeight: 44,
  },
  fieldLabel: { color: T.text, fontSize: 16, flexShrink: 1, marginRight: 10 },
  fieldInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fieldInput: {
    backgroundColor: T.cardAlt, color: T.text, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 8, fontSize: 16, minWidth: 70,
    textAlign: 'center',
  },
  fieldSuffix: { color: T.textDim, fontSize: 14 },
  genderRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1 },
  genderChip: {
    backgroundColor: T.cardAlt, borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  genderChipActive: { backgroundColor: T.accent },
  genderChipText: { color: T.textDim, fontSize: 14 },
  genderChipTextActive: { color: T.text, fontWeight: '700' },
  actionBtn: {
    backgroundColor: T.cardAlt, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center',
  },
  importBtn: { backgroundColor: '#3D4A73' },
  actionBtnText: { color: T.text, fontSize: 16, fontWeight: '600' },
  prChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  prChip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16,
    backgroundColor: T.cardAlt, borderWidth: 1, borderColor: T.border,
  },
  prChipActive: { backgroundColor: T.accent, borderColor: T.accent },
  prChipText: { color: T.textDim, fontSize: 13 },
  prChipTextActive: { color: T.text, fontWeight: '700' },
  prSinceText: { color: T.accent, fontSize: 14, marginTop: 10, fontWeight: '600' },
  conventionText: { color: T.textFaint, fontSize: 12, lineHeight: 17 },
  toast: {
    position: 'absolute', left: 24, right: 24,
    backgroundColor: T.cardAlt, borderRadius: 10,
    paddingVertical: 12, alignItems: 'center',
    borderWidth: 1, borderColor: T.border,
  },
  toastText: { color: T.text, fontSize: 14, fontWeight: '600' },
});

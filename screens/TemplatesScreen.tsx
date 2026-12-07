import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, RefreshControl,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Play, Trash2, Download, Layers } from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import type { WorkoutTemplate } from '../src/types';
import { useI18n } from '../src/providers/I18nProvider';

/**
 * Templates area — reusable workout blueprints, kept separate from the
 * history carousel. Imported shared workouts land here (source = 'imported')
 * rather than in the log of performed sessions, so importing never pollutes
 * your actual training history. Start a workout from any template.
 */
export default function TemplatesScreen() {
  const dl = useDataLayer();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
  const [exerciseNames, setExerciseNames] = useState<Record<string, string[]>>({});
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const list = await dl.templates.getAll();
    setTemplates(list);
    // Resolve exercise names per template for the preview line.
    const names: Record<string, string[]> = {};
    for (const t of list) {
      const ids = [...new Set(
        t.exerciseGroups.flatMap(g => g.entries.map(e => e.exerciseId))
      )];
      const exercises = await dl.exercises.getByIds(ids);
      const byId = new Map(exercises.map(e => [e.id, e.name]));
      names[t.id] = t.exerciseGroups
        .flatMap(g => g.entries.map(e => byId.get(e.exerciseId) ?? '?'));
    }
    setExerciseNames(names);
  }, [dl, locale]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const startWorkout = useCallback(async (template: WorkoutTemplate) => {
    const inProgress = await dl.workouts.getByStatus('in_progress');
    if (inProgress.length > 0) {
      Alert.alert(t('common.workoutInProgressTitle'), t('common.workoutInProgressBody'));
      return;
    }
    await dl.workoutService.startFromTemplate(template.id);
    navigation.navigate('ActiveWorkout');
  }, [dl, navigation, t]);

  const deleteTemplate = useCallback((template: WorkoutTemplate) => {
    Alert.alert(t('templates.deleteTitle'), t('templates.deleteBody', { name: template.name }), [
      { text: t('common.keep'), style: 'cancel' },
      {
        text: t('common.delete'), style: 'destructive',
        onPress: async () => { await dl.templates.delete(template.id); await load(); },
      },
    ]);
  }, [dl, load, t]);

  const renderTemplate = ({ item }: { item: WorkoutTemplate }) => {
    const imported = item.source.type === 'imported';
    const names = exerciseNames[item.id] ?? [];
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
            {imported && (
              <View style={styles.importedTag}>
                <Download color={T.accentBar} size={12} />
                <Text style={styles.importedText}>
                  {t('templates.imported')}{item.source.author ? ` · ${item.source.author}` : ''}
                </Text>
              </View>
            )}
          </View>
          <TouchableOpacity onPress={() => deleteTemplate(item)} hitSlop={8}>
            <Trash2 color={T.textDim} size={20} />
          </TouchableOpacity>
        </View>

        <Text style={styles.cardExercises} numberOfLines={3}>
          {names.length > 0 ? names.join(', ') : t('common.noExercises')}
        </Text>

        <TouchableOpacity style={styles.startBtn} onPress={() => startWorkout(item)}>
          <Play color={T.text} size={16} />
          <Text style={styles.startText}>{t('templates.start')}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <Text style={styles.screenTitle}>{t('templates.title')}</Text>
      <FlatList
        data={templates}
        keyExtractor={i => i.id}
        renderItem={renderTemplate}
        contentContainerStyle={{ padding: 16, paddingBottom: 120, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={T.accent} />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Layers color={T.textFaint} size={48} />
            <Text style={styles.emptyTitle}>{t('templates.emptyTitle')}</Text>
            <Text style={styles.emptyText}>{t('templates.emptyText')}</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg },
  screenTitle: {
    color: T.text, fontSize: 28, fontWeight: '800',
    paddingHorizontal: 16, marginBottom: 4,
  },
  card: { backgroundColor: T.card, borderRadius: 16, padding: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  cardTitle: { color: T.text, fontSize: 18, fontWeight: '700' },
  importedTag: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  importedText: { color: T.accentBar, fontSize: 12, fontWeight: '600' },
  cardExercises: { color: T.textDim, fontSize: 14, marginTop: 10, lineHeight: 20 },
  startBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: T.accent, borderRadius: 12, paddingVertical: 12, marginTop: 14,
  },
  startText: { color: T.text, fontSize: 15, fontWeight: '700' },
  empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 30, gap: 14 },
  emptyTitle: { color: T.text, fontSize: 18, fontWeight: '700' },
  emptyText: { color: T.textDim, fontSize: 14, textAlign: 'center', lineHeight: 21 },
});

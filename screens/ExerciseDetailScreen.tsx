import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, HelpCircle, Pencil } from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import { useI18n } from '../src/providers/I18nProvider';
import {
  muscleName, muscleGroupName, exerciseTypeName, equipmentName,
} from '../src/i18n/taxonomyNames';
import type { Exercise, SimilarExercise } from '../src/types';

type Tab = 'instructions' | 'muscles';

export default function ExerciseDetailScreen({ navigation, route }: any) {
  const dl = useDataLayer();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const exerciseId: string = route.params?.exerciseId;
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [similar, setSimilar] = useState<SimilarExercise[]>([]);
  const [tab, setTab] = useState<Tab>('instructions');

  useEffect(() => {
    (async () => {
      const ex = await dl.exercises.getById(exerciseId);
      setExercise(ex);
      if (ex) {
        const sim = await dl.similarity.getSimilar(ex.id, { limit: 6 });
        setSimilar(sim);
      }
    })();
  }, [exerciseId, dl, locale]);

  // Persisted per-exercise flag: weight is aid (band/machine), not load.
  const handleToggleAssisted = async (value: boolean) => {
    if (!exercise) return;
    const updated = await dl.exercises.update(exercise.id, { isAssisted: value });
    if (updated) setExercise(updated);
  };

  if (!exercise) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <Text style={styles.dimText}>{t('common.loading')}</Text>
      </View>
    );
  }

  const instructionLines = exercise.instructions
    .split('\n')
    .map(l => l.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ArrowLeft color={T.text} size={22} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{exercise.name}</Text>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.navigate('ExerciseEditor', {
            exerciseId: exercise.id,
            onSaved: (ex: Exercise) => navigation.replace('ExerciseDetail', { exerciseId: ex.id }),
          })}
        >
          <Pencil color={T.text} size={20} />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tab, tab === 'instructions' && styles.tabActive]}
          onPress={() => setTab('instructions')}
        >
          <Text style={[styles.tabText, tab === 'instructions' && styles.tabTextActive]}>
            {t('detail.instructions')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, tab === 'muscles' && styles.tabActive]}
          onPress={() => setTab('muscles')}
        >
          <Text style={[styles.tabText, tab === 'muscles' && styles.tabTextActive]}>
            {t('detail.muscles')}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
        {tab === 'instructions' ? (
          <>
            {/* Type / equipment badges */}
            <View style={styles.badgeRow}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{exerciseTypeName(exercise.type, locale)}</Text>
              </View>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{equipmentName(exercise.equipment, locale)}</Text>
              </View>
            </View>

            {/* Assisted toggle — weight counts as aid, shown as negative */}
            <View style={styles.assistRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={styles.assistTitle}>{t('detail.assistedTitle')}</Text>
                <Text style={styles.assistText}>{t('detail.assistedText')}</Text>
              </View>
              <Switch
                value={exercise.isAssisted}
                onValueChange={handleToggleAssisted}
                trackColor={{ true: T.accent, false: T.border }}
                thumbColor={T.text}
              />
            </View>

            {instructionLines.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>{t('detail.instructions')}</Text>
                <View style={styles.cardBlock}>
                  {instructionLines.map((line, i) => (
                    <View key={i} style={styles.instructionRow}>
                      <Text style={styles.instructionNum}>{i + 1}.</Text>
                      <Text style={styles.instructionText}>{line}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}

            {exercise.notes.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>{t('detail.comment')}</Text>
                <View style={styles.cardBlock}>
                  <Text style={styles.commentText}>{exercise.notes}</Text>
                </View>
              </>
            )}

            {similar.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>{t('detail.similar')}</Text>
                <View style={styles.similarList}>
                  {similar.map(s => (
                    <TouchableOpacity
                      key={s.exerciseId}
                      style={styles.similarRow}
                      onPress={() => navigation.push('ExerciseDetail', { exerciseId: s.exerciseId })}
                    >
                      <Text style={styles.similarName}>{s.name}</Text>
                      <HelpCircle color={T.textDim} size={22} />
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </>
        ) : (
          <>
            <Text style={styles.sectionTitle}>{t('detail.primary')}</Text>
            <View style={styles.cardBlock}>
              {exercise.primaryMuscles.length > 0 ? exercise.primaryMuscles.map(m => (
                <Text key={m} style={styles.muscleRow}>• {muscleName(m, locale)}</Text>
              )) : <Text style={styles.dimText}>{t('detail.notMapped')}</Text>}
            </View>

            {exercise.secondaryMuscles.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>{t('detail.secondary')}</Text>
                <View style={styles.cardBlock}>
                  {exercise.secondaryMuscles.map(m => (
                    <Text key={m} style={styles.muscleRow}>• {muscleName(m, locale)}</Text>
                  ))}
                </View>
              </>
            )}

            {exercise.muscleGroups.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>{t('detail.groups')}</Text>
                <View style={styles.groupChipRow}>
                  {exercise.muscleGroups.map(g => (
                    <View key={g} style={styles.groupChip}>
                      <Text style={styles.groupChipText}>{muscleGroupName(g, locale)}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg },
  dimText: { color: T.textDim, padding: 20 },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12, gap: 14,
  },
  backBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: T.cardAlt,
    justifyContent: 'center', alignItems: 'center',
  },
  title: { color: T.text, fontSize: 22, fontWeight: '700', flex: 1 },

  tabRow: {
    flexDirection: 'row', marginHorizontal: 16, marginBottom: 8,
    backgroundColor: T.card, borderRadius: 12, overflow: 'hidden',
  },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabActive: { backgroundColor: '#3D4A73' },
  tabText: { color: T.textDim, fontSize: 16, fontWeight: '600' },
  tabTextActive: { color: T.text },

  badgeRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 10 },
  badge: {
    backgroundColor: T.cardAlt, borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 6,
  },
  badgeText: { color: T.textDim, fontSize: 13, fontWeight: '600' },

  assistRow: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 16, marginTop: 14,
    backgroundColor: T.card, borderRadius: 14, padding: 14,
  },
  assistTitle: { color: T.text, fontSize: 15, fontWeight: '700' },
  assistText: { color: T.textDim, fontSize: 12, lineHeight: 17, marginTop: 3 },

  sectionTitle: {
    color: T.text, fontSize: 20, fontWeight: '700',
    marginTop: 24, marginBottom: 10, paddingHorizontal: 16,
  },
  cardBlock: {
    backgroundColor: T.card, borderRadius: 16,
    marginHorizontal: 16, padding: 18, gap: 12,
  },
  instructionRow: { flexDirection: 'row', gap: 8 },
  instructionNum: { color: T.text, fontSize: 16, lineHeight: 24 },
  instructionText: { color: T.text, fontSize: 16, lineHeight: 24, flex: 1 },
  commentText: { color: T.text, fontSize: 16, lineHeight: 24 },

  similarList: { marginHorizontal: 16, gap: 2 },
  similarRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: T.card, paddingHorizontal: 18, paddingVertical: 18,
    borderBottomWidth: 1, borderBottomColor: T.bg, borderRadius: 4,
  },
  similarName: { color: T.text, fontSize: 16, flex: 1, marginRight: 10 },

  muscleRow: { color: T.text, fontSize: 16, lineHeight: 26 },
  groupChipRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16,
  },
  groupChip: {
    backgroundColor: T.cardAlt, borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  groupChipText: { color: T.text, fontSize: 14 },
});

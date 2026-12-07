import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, TextInput, StyleSheet, FlatList, TouchableOpacity, ScrollView,
} from 'react-native';
import { HelpCircle, Plus } from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import { EXERCISE_TYPES, EQUIPMENT, MUSCLE_GROUPS } from '../src/domain/taxonomy';
import { useI18n } from '../src/providers/I18nProvider';
import {
  muscleName, muscleGroupName, equipmentName, exerciseTypeName,
} from '../src/i18n/taxonomyNames';
import type { StringKey } from '../src/i18n/translate';
import type { Exercise, ExerciseType, Equipment, ExerciseSort } from '../src/types';

/** Toggle a value in/out of a selection array */
function toggle<T>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter(v => v !== value) : [...arr, value];
}

export default function SearchExerciseScreen({ navigation, route }: any) {
  const dl = useDataLayer();
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState<ExerciseType[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [muscleGroupIds, setMuscleGroupIds] = useState<string[]>([]);
  const [results, setResults] = useState<Exercise[]>([]);
  const [sort, setSort] = useState<ExerciseSort>('most_used');

  const hasFilters = types.length > 0 || equipment.length > 0 || muscleGroupIds.length > 0;

  // Search whenever query or any filter changes (debounced)
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const found = await dl.exercises.search({
          query: query.trim() || undefined,
          types: types.length > 0 ? types : undefined,
          equipment: equipment.length > 0 ? equipment : undefined,
          muscleGroupIds: muscleGroupIds.length > 0 ? muscleGroupIds : undefined,
          sort,
        });
        setResults(found);
      } catch (err) {
        console.error('Search error:', err);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [query, types, equipment, muscleGroupIds, sort, dl, locale]);

  const onSelect = useCallback((exercise: Exercise) => {
    if (route.params?.onSelect) route.params.onSelect(exercise);
    navigation.goBack();
  }, [navigation, route]);

  const clearFilters = useCallback(() => {
    setTypes([]); setEquipment([]); setMuscleGroupIds([]);
  }, []);

  const renderExercise = ({ item }: { item: Exercise }) => (
    <TouchableOpacity style={styles.exerciseRow} onPress={() => onSelect(item)}>
      <View style={{ flex: 1 }}>
        <Text style={styles.exerciseName}>{item.name}</Text>
        <Text style={styles.muscleName}>
          {item.primaryMuscles.map(m => muscleName(m, locale)).join(', ')}
          {item.secondaryMuscles.length > 0
            ? ` · ${item.secondaryMuscles.map(m => muscleName(m, locale)).join(', ')}`
            : ''}
        </Text>
        <Text style={styles.typeTag}>
          {exerciseTypeName(item.type, locale)}
          {'  ·  '}{equipmentName(item.equipment, locale)}
          {'  ·  '}{item.muscleGroups.map(g => muscleGroupName(g, locale)).join(', ')}
        </Text>
      </View>
      <TouchableOpacity
        onPress={() => navigation.navigate('ExerciseDetail', { exerciseId: item.id })}
        hitSlop={10}
        style={styles.infoBtn}
      >
        <HelpCircle color={T.textDim} size={24} />
      </TouchableOpacity>
    </TouchableOpacity>
  );

  const chipRows = useMemo(() => ([
    {
      key: 'type',
      items: EXERCISE_TYPES.map(et => ({
        id: et.id, label: exerciseTypeName(et.id, locale), active: types.includes(et.id),
        onPress: () => setTypes(prev => toggle(prev, et.id)),
      })),
    },
    {
      key: 'equipment',
      items: EQUIPMENT.map(e => ({
        id: e.id, label: equipmentName(e.id, locale), active: equipment.includes(e.id),
        onPress: () => setEquipment(prev => toggle(prev, e.id)),
      })),
    },
    {
      key: 'muscleGroup',
      items: MUSCLE_GROUPS.map(g => ({
        id: g.id, label: muscleGroupName(g.id, locale), active: muscleGroupIds.includes(g.id),
        onPress: () => setMuscleGroupIds(prev => toggle(prev, g.id)),
      })),
    },
  ]), [types, equipment, muscleGroupIds, locale]);

  return (
    <View style={styles.container}>
      <View style={styles.searchHeader}>
        <TextInput
          style={styles.searchInput}
          placeholder={t('search.placeholder')}
          placeholderTextColor="#888"
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCorrect={false}
        />
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.cancelText}>{t('common.cancel')}</Text>
        </TouchableOpacity>
      </View>

      {chipRows.map(row => (
        <ScrollView
          key={row.key}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipRow}
          contentContainerStyle={styles.chipRowContent}
        >
          {row.items.map(chip => (
            <TouchableOpacity
              key={chip.id}
              style={[styles.chip, chip.active && styles.chipActive]}
              onPress={chip.onPress}
            >
              <Text style={[styles.chipText, chip.active && styles.chipTextActive]}>
                {chip.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      ))}

      <View style={styles.resultBar}>
        <Text style={styles.resultCount}>
          {t('count.exercises', { count: results.length })}
        </Text>
        {hasFilters && (
          <TouchableOpacity onPress={clearFilters}>
            <Text style={styles.clearText}>{t('search.clearFilters')}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Sort + New exercise */}
      <View style={styles.sortBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10 }}>
          {([
            ['most_used', 'sort.mostUsed'],
            ['least_used', 'sort.leastUsed'],
            ['name', 'sort.az'],
          ] as [ExerciseSort, StringKey][]).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.sortChip, sort === key && styles.sortChipActive]}
              onPress={() => setSort(key)}
            >
              <Text style={[styles.sortChipText, sort === key && styles.sortChipTextActive]}>
                {t(label)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity
          style={styles.newExerciseBtn}
          onPress={() => navigation.navigate('ExerciseEditor', {
            onSaved: (ex: Exercise) => onSelect(ex),
          })}
        >
          <Plus color={T.text} size={16} />
          <Text style={styles.newExerciseText}>{t('search.new')}</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={results}
        keyExtractor={item => item.id}
        renderItem={renderExercise}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg, paddingTop: 50 },
  searchHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginBottom: 14 },
  searchInput: {
    flex: 1, backgroundColor: T.cardAlt, color: T.text,
    padding: 14, borderRadius: 12, marginRight: 15, fontSize: 16,
  },
  cancelText: { color: T.accent, fontSize: 16, fontWeight: '600' },

  // Filter chips — roomier sizing and spacing for readability
  chipRow: { flexGrow: 0, flexShrink: 0, marginBottom: 13, height: 30 },
  chipRowContent: { paddingHorizontal: 10, gap: 12, marginBottom: 0 },
  chip: {
    paddingHorizontal: 18, paddingVertical: 1, borderRadius: 22,
    backgroundColor: T.card, borderWidth: 1, borderColor: T.border, 
  },
  chipActive: { backgroundColor: T.accent, borderColor: T.accent },
  chipText: { color: T.textDim, fontSize: 12, },
  chipTextActive: { color: T.text, fontWeight: '700' },

  sortBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, marginBottom: 10, gap: 10,
  },
  sortChip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18,
    backgroundColor: T.card, borderWidth: 1, borderColor: T.border,
  },
  sortChipActive: { backgroundColor: T.cardAlt, borderColor: T.accent },
  sortChipText: { color: T.textDim, fontSize: 13 },
  sortChipTextActive: { color: T.text, fontWeight: '700' },
  newExerciseBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: T.accent, borderRadius: 18,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  newExerciseText: { color: T.text, fontSize: 13, fontWeight: '700' },
  resultBar: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingHorizontal: 20, marginTop: 6, marginBottom: 10,
  },
  resultCount: { color: T.textDim, fontSize: 13 },
  clearText: { color: T.accent, fontSize: 13, fontWeight: '600' },

  exerciseRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 16, paddingHorizontal: 20,
    borderBottomWidth: 1, borderBottomColor: T.card,
  },
  infoBtn: { marginLeft: 12 },
  exerciseName: { color: T.text, fontSize: 17, fontWeight: 'bold' },
  muscleName: { color: T.textDim, fontSize: 13, marginTop: 3 },
  typeTag: {
    color: T.accentBar, fontSize: 11, marginTop: 4,
    opacity: 0.85, textTransform: 'uppercase',
  },
});

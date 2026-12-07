import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  Alert, ActivityIndicator, Switch, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check } from 'lucide-react-native';
import { useDataLayer } from '../src/providers/DataLayerProvider';
import { T } from '../src/ui/theme';
import { EXERCISE_TYPES, EQUIPMENT, MUSCLES, MUSCLE_GROUPS } from '../src/domain/taxonomy';
import { useI18n } from '../src/providers/I18nProvider';
import {
  muscleName, muscleGroupName, exerciseTypeName, equipmentName,
} from '../src/i18n/taxonomyNames';
import type { Exercise, ExerciseType, Equipment } from '../src/types';

type Activation = 'none' | 'primary' | 'secondary';

/**
 * Create a new exercise or edit an existing one. Editing a catalog (seeded)
 * exercise forks a "my version" copy via derivedFromId; the original stays
 * intact for sharing. Editing a user exercise saves in place.
 */
export default function ExerciseEditorScreen({ navigation, route }: any) {
  const dl = useDataLayer();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const editId: string | undefined = route?.params?.exerciseId;
  const onSaved: ((ex: Exercise) => void) | undefined = route?.params?.onSaved;

  const [loading, setLoading] = useState(!!editId);
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState<Exercise | null>(null);

  const [name, setName] = useState('');
  const [type, setType] = useState<ExerciseType>('strength');
  const [equipment, setEquipment] = useState<Equipment>('barbells');
  const [isAssisted, setIsAssisted] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [notes, setNotes] = useState('');
  const [activation, setActivation] = useState<Record<string, Activation>>({});
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!editId) return;
    (async () => {
      const ex = await dl.exercises.getById(editId);
      if (ex) {
        setOriginal(ex);
        setName(ex.name);
        setType(ex.type);
        setEquipment(ex.equipment);
        setIsAssisted(ex.isAssisted);
        setInstructions(ex.instructions);
        setNotes(ex.notes);
        const act: Record<string, Activation> = {};
        for (const m of ex.primaryMuscles) act[m] = 'primary';
        for (const m of ex.secondaryMuscles) act[m] = 'secondary';
        setActivation(act);
      }
      setLoading(false);
    })();
  }, [editId, dl]);

  const cycleActivation = useCallback((muscleId: string) => {
    setActivation(prev => {
      const cur = prev[muscleId] ?? 'none';
      const next: Activation =
        cur === 'none' ? 'primary' : cur === 'primary' ? 'secondary' : 'none';
      const copy = { ...prev };
      if (next === 'none') delete copy[muscleId];
      else copy[muscleId] = next;
      return copy;
    });
  }, []);

  const handleSave = useCallback(async () => {
    if (name.trim().length === 0) {
      Alert.alert(t('editor.nameRequiredTitle'), t('editor.nameRequiredBody'));
      return;
    }
    const primaryMuscles = Object.keys(activation).filter(m => activation[m] === 'primary');
    const secondaryMuscles = Object.keys(activation).filter(m => activation[m] === 'secondary');

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        type, equipment, isAssisted,
        instructions: instructions.trim(),
        notes: notes.trim(),
        primaryMuscles, secondaryMuscles,
        media: original?.media ?? { images: [], videoUrl: null },
      };

      let saved: Exercise;
      if (!original) {
        // Brand new user exercise
        saved = await dl.exercises.create({ ...payload, isUserCreated: true });
      } else if (original.isUserCreated) {
        // Edit user exercise in place
        saved = (await dl.exercises.update(original.id, payload))!;
      } else {
        // Editing a catalog exercise → fork a "my version" copy
        saved = await dl.exercises.create({
          ...payload,
          isUserCreated: true,
          derivedFromId: original.derivedFromId ?? original.id,
        });
      }
      onSaved?.(saved);
      navigation.goBack();
    } catch (err) {
      Alert.alert(t('editor.saveFailed'), String(err));
    } finally {
      setSaving(false);
    }
  }, [name, type, equipment, isAssisted, instructions, notes, activation, original, dl, navigation, onSaved, t]);

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 40 }]}>
        <ActivityIndicator color={T.accent} />
      </View>
    );
  }

  const isCatalogEdit = original && !original.isUserCreated;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
          <ArrowLeft color={T.text} size={22} />
        </TouchableOpacity>
        <Text style={styles.title}>
          {original ? t('editor.editTitle') : t('editor.newTitle')}
        </Text>
        <TouchableOpacity style={styles.iconBtn} onPress={handleSave} disabled={saving}>
          {saving ? <ActivityIndicator color={T.green} /> : <Check color={T.green} size={24} />}
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={insets.top}
      >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ padding: 16, paddingBottom: 220 }}
        keyboardShouldPersistTaps="handled"
      >
        {isCatalogEdit && (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{t('editor.catalogNotice')}</Text>
          </View>
        )}

        <Text style={styles.label}>{t('editor.name')}</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder={t('editor.namePlaceholder')}
          placeholderTextColor={T.textFaint}
        />

        <Text style={styles.label}>{t('editor.type')}</Text>
        <View style={styles.chipWrap}>
          {EXERCISE_TYPES.map(et => (
            <TouchableOpacity
              key={et.id}
              style={[styles.chip, type === et.id && styles.chipActive]}
              onPress={() => setType(et.id)}
            >
              <Text style={[styles.chipText, type === et.id && styles.chipTextActive]}>
                {exerciseTypeName(et.id, locale)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>{t('editor.equipment')}</Text>
        <View style={styles.chipWrap}>
          {EQUIPMENT.map(e => (
            <TouchableOpacity
              key={e.id}
              style={[styles.chip, equipment === e.id && styles.chipActive]}
              onPress={() => setEquipment(e.id)}
            >
              <Text style={[styles.chipText, equipment === e.id && styles.chipTextActive]}>
                {equipmentName(e.id, locale)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.assistRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>{t('detail.assistedTitle')}</Text>
            <Text style={styles.hint}>{t('editor.assistedHint')}</Text>
          </View>
          <Switch
            value={isAssisted}
            onValueChange={setIsAssisted}
            trackColor={{ true: T.accent, false: T.border }}
            thumbColor={T.text}
          />
        </View>

        <Text style={styles.label}>{t('detail.muscles')}</Text>
        <Text style={styles.hint}>{t('editor.musclesHint')}</Text>
        {MUSCLE_GROUPS.map(group => {
          const groupMuscles = MUSCLES.filter(m => m.muscleGroupId === group.id);
          return (
            <View key={group.id} style={styles.muscleGroup}>
              <Text style={styles.muscleGroupName}>{muscleGroupName(group.id, locale)}</Text>
              <View style={styles.chipWrap}>
                {groupMuscles.map(m => {
                  const state = activation[m.id] ?? 'none';
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        styles.muscleChip,
                        state === 'primary' && styles.muscleChipPrimary,
                        state === 'secondary' && styles.muscleChipSecondary,
                      ]}
                      onPress={() => cycleActivation(m.id)}
                    >
                      <Text style={[
                        styles.muscleChipText,
                        state !== 'none' && styles.muscleChipTextActive,
                      ]}>
                        {muscleName(m.id, locale)}
                        {state === 'primary' ? ' •' : state === 'secondary' ? ' ◦' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        })}

        <Text style={styles.label}>{t('detail.instructions')}</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          value={instructions}
          onChangeText={setInstructions}
          onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250)}
          placeholder={t('editor.instructionsPlaceholder')}
          placeholderTextColor={T.textFaint}
          multiline
        />

        <Text style={styles.label}>{t('detail.comment')}</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          value={notes}
          onChangeText={setNotes}
          onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250)}
          placeholder={t('editor.commentPlaceholder')}
          placeholderTextColor={T.textFaint}
          multiline
        />
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: T.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10,
  },
  iconBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: T.cardAlt,
    justifyContent: 'center', alignItems: 'center',
  },
  title: { color: T.text, fontSize: 20, fontWeight: '700' },
  noticeBox: {
    backgroundColor: T.cardAlt, borderRadius: 12, padding: 12, marginBottom: 16,
    borderLeftWidth: 3, borderLeftColor: T.accentBar,
  },
  noticeText: { color: T.textDim, fontSize: 13, lineHeight: 19 },
  label: { color: T.text, fontSize: 15, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  hint: { color: T.textFaint, fontSize: 12, marginBottom: 8, lineHeight: 17 },
  input: {
    backgroundColor: T.card, color: T.text, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 16,
  },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20,
    backgroundColor: T.card, borderWidth: 1, borderColor: T.border,
  },
  chipActive: { backgroundColor: T.accent, borderColor: T.accent },
  chipText: { color: T.textDim, fontSize: 14 },
  chipTextActive: { color: T.text, fontWeight: '700' },
  assistRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  muscleGroup: { marginBottom: 14 },
  muscleGroupName: { color: T.textDim, fontSize: 13, fontWeight: '600', marginBottom: 8 },
  muscleChip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16,
    backgroundColor: T.card, borderWidth: 1, borderColor: T.border,
  },
  muscleChipPrimary: { backgroundColor: T.accent, borderColor: T.accent },
  muscleChipSecondary: { backgroundColor: T.accentBar, borderColor: T.accentBar },
  muscleChipText: { color: T.textDim, fontSize: 13 },
  muscleChipTextActive: { color: T.text, fontWeight: '700' },
});

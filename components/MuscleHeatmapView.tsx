import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Body from 'react-native-body-highlighter';
import type { MuscleIntensity } from '../src/types';
import { MUSCLE_TO_SLUG } from '../src/domain/bodyMap';
import { useI18n } from '../src/providers/I18nProvider';

/**
 * Convert our MuscleIntensity data to the body-highlighter format.
 * Aggregates by slug (multiple muscles can collapse to one body region,
 * e.g. front/middle/rear deltoids + rotator-cuff all → "deltoids").
 * Intensity: 1 = light (<6 sets), 2 = moderate (6–11), 3 = heavy (≥12).
 */
function toBodyData(heatmapData: MuscleIntensity[]): Array<{ slug: string; intensity: number }> {
  const slugMap = new Map<string, number>();

  for (const mi of heatmapData) {
    if (mi.totalSets === 0) continue;
    const slug = MUSCLE_TO_SLUG[mi.muscleId];
    if (!slug) continue;

    const existing = slugMap.get(slug) ?? 0;
    slugMap.set(slug, existing + mi.totalSets);
  }

  const result: Array<{ slug: string; intensity: number }> = [];
  for (const [slug, sets] of slugMap) {
    // Map set count to intensity 1-3
    let intensity = 1;
    if (sets >= 6) intensity = 2;
    if (sets >= 12) intensity = 3;
    result.push({ slug, intensity });
  }

  return result;
}

interface Props {
  data: MuscleIntensity[];
  accentColor?: string;
}

export default function MuscleHeatmapView({ data, accentColor = '#FCF259' }: Props) {
  const [side, setSide] = useState<'front' | 'back'>('front');
  const { t } = useI18n();
  const bodyData = toBodyData(data);

  if (data.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>{t('heatmap.empty')}</Text>
      </View>
    );
  }

  // Count unique muscle groups trained
  const muscleCount = data.filter(m => m.totalSets > 0).length;
  const totalSets = data.reduce((s, m) => s + m.totalSets, 0);

  return (
    <View style={styles.container}>
      {/* Toggle front/back */}
      <View style={styles.toggleRow}>
        <TouchableOpacity
          style={[styles.toggleBtn, side === 'front' && styles.toggleActive]}
          onPress={() => setSide('front')}
        >
          <Text style={[styles.toggleText, side === 'front' && styles.toggleTextActive]}>{t('heatmap.front')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.toggleBtn, side === 'back' && styles.toggleActive]}
          onPress={() => setSide('back')}
        >
          <Text style={[styles.toggleText, side === 'back' && styles.toggleTextActive]}>{t('heatmap.back')}</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <Text style={styles.statsText}>
          {t('count.muscles', { count: muscleCount })} · {t('count.sets', { count: totalSets })}
        </Text>
      </View>

      {/* Body model */}
      <View style={styles.bodyContainer}>
        <Body
          data={bodyData as any}
          gender="male"
          side={side}
          scale={1.3}
          colors={['#577BC1', '#FCF259', '#ff6b6b']}
          border="#1a1a4e"
        />
      </View>

      {/* Intensity legend */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#577BC1' }]} />
          <Text style={styles.legendText}>{t('heatmap.light')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#FCF259' }]} />
          <Text style={styles.legendText}>{t('heatmap.moderate')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#ff6b6b' }]} />
          <Text style={styles.legendText}>{t('heatmap.heavy')}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 12 },
  empty: { padding: 32, alignItems: 'center' },
  emptyText: { color: '#577BC1', fontSize: 14 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  toggleBtn: {
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16,
    marginRight: 8, backgroundColor: '#1a1a4e',
  },
  toggleActive: { backgroundColor: '#FCF259' },
  toggleText: { color: '#577BC1', fontSize: 13, fontWeight: '600' },
  toggleTextActive: { color: '#000957' },
  statsText: { color: '#577BC1', fontSize: 12 },
  bodyContainer: { alignItems: 'center', minHeight: 260 },
  legendRow: { flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: '#577BC1', fontSize: 11 },
});

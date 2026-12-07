import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { T } from '../src/ui/theme';
import type { TimeSeriesPoint } from '../src/types';
import { useI18n } from '../src/providers/I18nProvider';
import { formatDate } from '../src/i18n/format';

export type ChartMetric = 'volumeKg' | 'durationMinutes' | 'totalReps';

interface Props {
  data: TimeSeriesPoint[];
  metric?: ChartMetric;
  color?: string;
}

// Units: kg and min are the same in every language; "reps" is translated.
const METRIC_UNIT: Record<ChartMetric, 'kg' | 'min' | 'reps'> = {
  volumeKg: 'kg',
  durationMinutes: 'min',
  totalReps: 'reps',
};

/** Simple bar chart over daily time-series points, metric-selectable. */
export default function VolumeChart({ data, metric = 'volumeKg', color = T.cVolume }: Props) {
  const { t, locale } = useI18n();
  if (data.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>{t('chart.empty')}</Text>
      </View>
    );
  }

  const values = data.map(d => d[metric] as number);
  const maxVal = Math.max(...values, 1);
  const showEveryNth = Math.max(1, Math.ceil(data.length / 8));

  const formatDay = (dateStr: string) => {
    const d = new Date(dateStr + 'T12:00:00');
    return data.length > 10
      ? formatDate(d, locale, { month: 'short', day: 'numeric' })
      : formatDate(d, locale, { weekday: 'narrow' });
  };

  return (
    <View style={styles.container}>
      <Text style={styles.axisLabel}>
        {METRIC_UNIT[metric] === 'reps' ? t('unit.reps') : METRIC_UNIT[metric]}
      </Text>
      <View style={styles.chartArea}>
        {data.map((point, i) => {
          const v = point[metric] as number;
          const height = Math.max((v / maxVal) * 100, 3);
          return (
            <View key={point.date + i} style={styles.barColumn}>
              <View style={styles.barWrapper}>
                <View style={[styles.bar, {
                  height: `${height}%`,
                  backgroundColor: color,
                  opacity: 0.55 + (v / maxVal) * 0.45,
                }]} />
              </View>
              <Text style={styles.dayLabel}>
                {i % showEveryNth === 0 ? formatDay(point.date) : ''}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingVertical: 8 },
  empty: { padding: 32, alignItems: 'center' },
  emptyText: { color: T.textDim, fontSize: 14 },
  axisLabel: { color: T.textDim, fontSize: 12, marginBottom: 8 },
  chartArea: { flexDirection: 'row', alignItems: 'flex-end', height: 110, gap: 2 },
  barColumn: { flex: 1, alignItems: 'center' },
  barWrapper: { width: '100%', height: 110, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '72%', borderRadius: 3, minHeight: 3 },
  dayLabel: { color: T.textFaint, fontSize: 8, marginTop: 4 },
});

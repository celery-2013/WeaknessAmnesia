import React from 'react';
import { View, StyleSheet } from 'react-native';
import Body from 'react-native-body-highlighter';
import { musclesToBodyData } from '../src/domain/bodyMap';
import { T } from '../src/ui/theme';

interface Props {
  /** muscleId → activation weight (primary should weigh more than secondary) */
  weights: Map<string, number>;
  scale?: number;
}

/**
 * Front + back silhouettes side-by-side, colored by muscle activation —
 * used in the active-workout Summary card.
 */
export default function SummaryBody({ weights, scale = 0.7 }: Props) {
  const data = musclesToBodyData(weights);
  return (
    <View style={styles.row}>
      <Body
        data={data as any}
        side="front"
        scale={scale}
        colors={[T.accentBar, T.accent, '#ff6b6b']}
      />
      <Body
        data={data as any}
        side="back"
        scale={scale}
        colors={[T.accentBar, T.accent, '#ff6b6b']}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
});

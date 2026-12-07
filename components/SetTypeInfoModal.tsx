import React from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity,
} from 'react-native';
import { SET_TYPE_DEFS, SET_TYPE_CYCLE, setTypeText } from '../src/domain/setTypes';
import { useI18n } from '../src/providers/I18nProvider';
import { T } from '../src/ui/theme';

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Explains every set type and its effect on statistics (long-press target).
 *
 * Structure note: the backdrop is an absolutely-positioned SIBLING of the
 * card, not its parent. With the old nested-Pressable layout the backdrop
 * competed with the ScrollView for the gesture, making scrolling flaky.
 * As siblings, touches on the card never involve the backdrop at all.
 */
export default function SetTypeInfoModal({ visible, onClose }: Props) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        {/* Backdrop — tap outside the card to close */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={styles.dim} />
        </Pressable>

        {/* Card — sibling of the backdrop, owns its own touches */}
        <View style={styles.card} pointerEvents="box-none">
          <View style={styles.cardInner}>
            <Text style={styles.title}>{t('setTypes.title')}</Text>
            <Text style={styles.subtitle}>{t('setTypes.subtitle')}</Text>
            <ScrollView
              style={styles.scroll}
              showsVerticalScrollIndicator
              persistentScrollbar
              nestedScrollEnabled
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              {SET_TYPE_CYCLE.map(id => {
                const d = SET_TYPE_DEFS[id];
                const txt = setTypeText(id, t);
                return (
                  <View key={id} style={styles.row}>
                    <View style={[styles.badge, { backgroundColor: d.color }]}>
                      <Text style={styles.badgeText}>{d.emoji}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{txt.name}</Text>
                      <Text style={styles.blurb}>{txt.blurb}</Text>
                      <Text style={styles.stats}>📊 {txt.statsNote}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>{t('common.gotIt')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)' },
  card: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  cardInner: {
    backgroundColor: T.cardAlt, borderRadius: 20, padding: 20,
    maxHeight: '100%',
  },
  title: { color: T.text, fontSize: 22, fontWeight: '800' },
  subtitle: { color: T.textDim, fontSize: 14, marginTop: 6, marginBottom: 14, lineHeight: 20 },
  scroll: { flexGrow: 0 },
  row: { flexDirection: 'row', gap: 14, marginBottom: 18 },
  badge: {
    width: 44, height: 44, borderRadius: 12,
    justifyContent: 'center', alignItems: 'center',
  },
  badgeText: { fontSize: 22 },
  name: { color: T.text, fontSize: 16, fontWeight: '700' },
  blurb: { color: T.textDim, fontSize: 14, marginTop: 3, lineHeight: 19 },
  stats: { color: T.textFaint, fontSize: 13, marginTop: 5, lineHeight: 18 },
  closeBtn: {
    backgroundColor: T.accent, borderRadius: 12,
    paddingVertical: 14, alignItems: 'center', marginTop: 10,
  },
  closeText: { color: T.text, fontSize: 16, fontWeight: '700' },
});

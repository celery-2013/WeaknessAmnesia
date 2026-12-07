import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, Pressable } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { T, PERIODS, type PeriodKey } from '../src/ui/theme';
import { useI18n } from '../src/providers/I18nProvider';

interface Props {
  value: PeriodKey;
  onChange: (key: PeriodKey) => void;
}

/** StrengthLog-style period dropdown ("The last 7 days" ▾) */
export default function PeriodSelector({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  return (
    <>
      <TouchableOpacity style={styles.button} onPress={() => setOpen(true)}>
        <Text style={styles.buttonText}>{t(`period.${value}`)}</Text>
        <ChevronDown color={T.accent} size={18} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={styles.menu}>
            {PERIODS.map(p => (
              <TouchableOpacity
                key={p.key}
                style={styles.option}
                onPress={() => { onChange(p.key); setOpen(false); }}
              >
                <Text style={[styles.optionText, p.key === value && styles.optionActive]}>
                  {t(`period.${p.key}`)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: T.cardAlt, borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 8,
  },
  buttonText: { color: T.text, fontSize: 14, fontWeight: '600' },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center', paddingHorizontal: 40,
  },
  menu: { backgroundColor: T.cardAlt, borderRadius: 16, paddingVertical: 8 },
  option: { paddingVertical: 16, paddingHorizontal: 24 },
  optionText: { color: T.text, fontSize: 16 },
  optionActive: { color: T.accent, fontWeight: '700' },
});

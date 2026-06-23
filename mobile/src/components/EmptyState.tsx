import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Spark from './Spark';
import { colors, radius } from '../theme';

const CHIPS = [
  'What needs my attention?',
  'Summarize today',
  'Draft a reply',
  'Plan the week',
];

export default function EmptyState({
  title = 'How can I help?',
  onChip,
}: {
  title?: string;
  onChip?: (text: string) => void;
}) {
  return (
    <View style={styles.root}>
      <Spark size={56} />
      <Text style={styles.title}>{title}</Text>
      <View style={styles.chips}>
        {CHIPS.map(c => (
          <TouchableOpacity
            key={c}
            style={styles.chip}
            activeOpacity={0.7}
            onPress={() => onChip?.(c)}>
            <Text style={styles.chipText}>{c}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18 },
  title: { color: colors.ink, fontSize: 22, fontWeight: '700', marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 8 },
  chip: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  chipText: { color: colors.dim, fontSize: 13.5 },
});

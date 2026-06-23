import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Spark from './Spark';
import { colors, radius } from '../theme';

export default function AppHeader({
  title = 'Jarvis',
  onMenu,
  right,
}: {
  title?: string;
  onMenu?: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <TouchableOpacity style={styles.burger} onPress={onMenu} activeOpacity={0.7}>
        <Text style={styles.burgerIcon}>☰</Text>
      </TouchableOpacity>
      <View style={styles.titleWrap}>
        <Spark size={20} />
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  burger: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burgerIcon: { color: colors.ink, fontSize: 17 },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 },
  title: { color: colors.ink, fontWeight: '700', fontSize: 17, flexShrink: 1 },
  right: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 10 },
});

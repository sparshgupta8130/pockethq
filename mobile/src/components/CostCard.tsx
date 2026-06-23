import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { useApp } from '../state/AppContext';

const pct = (a: number, b: number) => Math.min(100, Math.round((100 * a) / (b || 1)));
// warn/over colours mirror the web col() helper
const barColor = (a: number, b: number, fallback: string) => {
  const r = a / (b || 1);
  if (r >= 1) return colors.bad;
  if (r >= 0.8) return colors.warn;
  return fallback;
};

function Row({
  name,
  spend,
  ceiling,
  fill,
}: {
  name: string;
  spend: number;
  ceiling: number;
  fill: string;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.line}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.amt}>
          <Text style={styles.amtStrong}>${spend.toFixed(2)}</Text> / ${ceiling.toFixed(2)}
        </Text>
      </View>
      <View style={styles.bar}>
        <View
          style={[
            styles.barFill,
            { width: `${pct(spend, ceiling)}%`, backgroundColor: barColor(spend, ceiling, fill) },
          ]}
        />
      </View>
    </View>
  );
}

export default function CostCard() {
  const { cost } = useApp();
  if (!cost) return null;
  return (
    <View style={styles.card}>
      <Row name="Primary budget" spend={cost.p1_spend} ceiling={cost.p1_ceiling} fill={colors.blue} />
      <Row name="Secondary budget" spend={cost.p2_spend} ceiling={cost.p2_ceiling} fill={colors.g2} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12, gap: 4 },
  row: { marginBottom: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { color: colors.dim, fontSize: 12 },
  amt: { color: colors.dim, fontSize: 12 },
  amtStrong: { color: colors.ink, fontWeight: '700' },
  bar: {
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 5,
    marginTop: 3,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 5 },
});

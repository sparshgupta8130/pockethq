import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { colors } from '../theme';
import type { PipelineStage, StageEvent, StageState } from '../api/types';

/**
 * Live company-pipeline checklist. Renders the latest `stage` snapshot as a row-per-stage
 * checklist (pending → running → done/failed) with a footer showing elapsed time, running cost,
 * and a best-effort "~N min left". Replaces the single "…is working" line for company turns.
 */
function mmss(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toString().padStart(2, '0')}`;
}

function RunningDot() {
  const pulse = useSharedValue(0.4);
  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 700, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse]);
  const style = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.8 + pulse.value * 0.35 }],
  }));
  return <Animated.View style={[styles.dot, styles.dotRunning, style]} />;
}

function StageIcon({ state }: { state: StageState }) {
  if (state === 'running') return <RunningDot />;
  if (state === 'done') return <Text style={[styles.glyph, styles.doneGlyph]}>✓</Text>;
  if (state === 'failed') return <Text style={[styles.glyph, styles.failGlyph]}>✕</Text>;
  return <View style={[styles.dot, styles.dotPending]} />;
}

function StageRow({ s }: { s: PipelineStage }) {
  return (
    <View style={styles.row}>
      <View style={styles.iconCell}>
        <StageIcon state={s.state} />
      </View>
      <Text
        style={[
          styles.label,
          s.state === 'pending' && styles.labelPending,
          s.state === 'done' && styles.labelDone,
        ]}
        numberOfLines={1}>
        {s.label}
        {s.note ? <Text style={styles.note}> — {s.note}</Text> : null}
      </Text>
    </View>
  );
}

export default function PipelineStatus({ stage }: { stage: StageEvent }) {
  // Tick a local clock so elapsed advances smoothly between snapshots (which only arrive on a
  // stage transition). Re-sync to the server's elapsed_s whenever a fresh snapshot lands.
  const base = useRef({ elapsed: stage.elapsed_s ?? 0, at: Date.now() });
  const [, force] = useState(0);
  useEffect(() => {
    base.current = { elapsed: stage.elapsed_s ?? 0, at: Date.now() };
  }, [stage]);
  useEffect(() => {
    const t = setInterval(() => force(x => (x + 1) % 1e6), 1000);
    return () => clearInterval(t);
  }, []);

  const elapsed = base.current.elapsed + (Date.now() - base.current.at) / 1000;
  const remain = stage.eta_s != null ? stage.eta_s - elapsed : null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{stage.title}</Text>
      {stage.stages.map(s => (
        <StageRow key={s.key} s={s} />
      ))}
      <Text style={styles.footer}>
        {mmss(elapsed)} elapsed
        {stage.cost_usd != null ? ` · $${stage.cost_usd.toFixed(2)}` : ''}
        {remain != null && remain > 30
          ? ` · ~${Math.max(1, Math.round(remain / 60))} min left`
          : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 7,
    alignSelf: 'flex-start',
    maxWidth: '88%',
  },
  title: {
    color: colors.dim,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconCell: { width: 16, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotPending: { borderWidth: 1.5, borderColor: colors.dim, opacity: 0.5 },
  dotRunning: { backgroundColor: colors.g2 },
  glyph: { fontSize: 13, fontWeight: '800' },
  doneGlyph: { color: colors.ok },
  failGlyph: { color: colors.bad },
  label: { color: colors.ink, fontSize: 14, flex: 1 },
  labelPending: { color: colors.dim, opacity: 0.7 },
  labelDone: { color: colors.dim },
  note: { color: colors.dim, fontSize: 13 },
  footer: { color: colors.dim, fontSize: 11.5, marginTop: 3, opacity: 0.85 },
});

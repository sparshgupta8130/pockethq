import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { brandGradient, colors, engineDot, isGemini, radius } from '../theme';
import { useApp } from '../state/AppContext';
import { haptic } from '../util/haptics';
import type { Level } from '../api/types';

const shortEngine = (engine?: string, level?: string) =>
  (engine ? engine.split('—')[0].trim() : '') || level || '';

export default function ModelBadge() {
  const { state, setLevel } = useApp();
  const [open, setOpen] = useState(false);
  if (!state) return null;

  const level = state.level;
  const engines = state.level_engines || {};

  const choose = async (l: Level) => {
    setOpen(false);
    if (l !== level) {
      haptic.light();
      await setLevel(l);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={styles.badge}
        activeOpacity={0.7}
        onPress={() => setOpen(true)}>
        <View style={[styles.dot, { backgroundColor: engineDot(level) }]} />
        <Text style={styles.badgeText} numberOfLines={1}>
          {shortEngine(engines[level], level)}
        </Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheetWrap}>
            <SafeAreaView edges={['bottom']}>
              <View style={styles.sheet}>
                <View style={styles.grabber} />
                <Text style={styles.sheetTitle}>Reasoning level</Text>
                {(state.levels || []).map(l => {
                  const active = l === level;
                  const lgem = isGemini(l);
                  return (
                    <TouchableOpacity
                      key={l}
                      activeOpacity={0.8}
                      onPress={() => choose(l)}
                      style={[styles.option, active && styles.optionActive]}>
                      <View style={styles.optionHead}>
                        {active ? (
                          <LinearGradient
                            colors={lgem ? brandGradient.colors : [colors.g1, colors.blue]}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={styles.levelPill}>
                            <Text style={styles.levelPillText}>{l}</Text>
                          </LinearGradient>
                        ) : (
                          <View style={styles.levelPillOff}>
                            <Text style={styles.levelPillOffText}>{l}</Text>
                          </View>
                        )}
                        {active && <Text style={styles.check}>✓</Text>}
                      </View>
                      <Text style={styles.engine}>{engines[l] || l}</Text>
                    </TouchableOpacity>
                  );
                })}
                {!state.google_ready && (
                  <Text style={styles.warn}>⚠ No Google key — high / xhigh unavailable</Text>
                )}
              </View>
            </SafeAreaView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    maxWidth: 180,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badgeText: { color: colors.ink, fontSize: 12, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheetWrap: {},
  sheet: {
    backgroundColor: colors.panelSolid,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    paddingTop: 10,
    gap: 10,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 8,
  },
  sheetTitle: { color: colors.dim, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
  option: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    padding: 12,
    gap: 6,
  },
  optionActive: { borderColor: 'rgba(120,140,255,0.5)' },
  optionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  levelPill: { borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 5 },
  levelPillText: { color: '#fff', fontWeight: '700', fontSize: 13, textTransform: 'capitalize' },
  levelPillOff: {
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  levelPillOffText: { color: colors.dim, fontWeight: '700', fontSize: 13, textTransform: 'capitalize' },
  check: { color: colors.blue, fontSize: 16, fontWeight: '700' },
  engine: { color: colors.dim, fontSize: 13, lineHeight: 18 },
  warn: { color: colors.warn, fontSize: 12, marginTop: 2 },
});

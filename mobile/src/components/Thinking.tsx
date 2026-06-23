import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { colors } from '../theme';

/** Pulsing orb + status line shown while the assistant is thinking (mirrors web .think). */
export default function Thinking({ text = 'Jarvis is thinking…' }: { text?: string }) {
  const pulse = useSharedValue(0.5);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [pulse]);

  const orbStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.85 + pulse.value * 0.25 }],
  }));

  return (
    <View style={styles.row}>
      <Animated.View style={[styles.orb, orbStyle]} />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 },
  orb: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.g2 },
  text: { color: colors.dim, fontSize: 14 },
});

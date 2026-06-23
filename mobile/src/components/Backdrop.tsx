import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { colors } from '../theme';

/**
 * Dark shell with two soft brand glows (blue top-left, red bottom-right), approximating the web
 * `body::before`. Uses GPU-cheap linear gradients rather than a full-screen SVG radial surface —
 * important on QHD+ devices where a large rasterized SVG is very expensive.
 */
export default function Backdrop({ children }: { children?: React.ReactNode }) {
  return (
    <View style={styles.root}>
      <LinearGradient
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        colors={['rgba(66,133,244,0.16)', 'rgba(66,133,244,0.0)']}
        locations={[0, 0.55]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 0.7 }}
      />
      <LinearGradient
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        colors={['rgba(155,114,203,0.0)', 'rgba(217,101,112,0.12)']}
        locations={[0.5, 1]}
        start={{ x: 0.2, y: 0.4 }}
        end={{ x: 1, y: 1 }}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});

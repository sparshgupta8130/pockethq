import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { brandGradient, colors, radius } from '../theme';

export default function Composer({
  onSend,
  disabled,
}: {
  onSend: (text: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const canSend = !!text.trim() && !disabled;

  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    setText('');
    onSend(t);
  };

  return (
    <View style={styles.wrap}>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="Message Jarvis…"
        placeholderTextColor={colors.dim}
        multiline
        editable={!disabled}
      />
      <TouchableOpacity activeOpacity={0.85} onPress={send} disabled={!canSend}>
        <LinearGradient
          colors={brandGradient.colors}
          locations={brandGradient.locations}
          start={brandGradient.start}
          end={brandGradient.end}
          style={[styles.fab, !canSend && styles.fabOff]}>
          <Text style={styles.fabIcon}>↑</Text>
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    maxHeight: 140,
    minHeight: 44,
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.xl,
    color: colors.ink,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 15,
  },
  fab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabOff: { opacity: 0.4 },
  fabIcon: { color: '#fff', fontSize: 22, fontWeight: '700', marginTop: -2 },
});

import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Spark from '../components/Spark';
import CostCard from '../components/CostCard';
import { brandGradient, colors, radius } from '../theme';
import { useApp } from '../state/AppContext';
import { fmtAgo } from '../util/time';
import type { SessionSummary } from '../api/types';

const PANEL_W = 300;

/**
 * Sessions sidebar as a self-managed Modal (no @react-navigation/drawer / Reanimated gesture
 * drawer — that combo crashed on-device). Slides in from the left with core RN Animated.
 */
export default function SessionsPanel({
  visible,
  onClose,
  onOpenSettings,
}: {
  visible: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const { sessions, currentSessionId, selectSession, newChat, renameSession, deleteSession } =
    useApp();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const tx = useRef(new Animated.Value(-PANEL_W)).current;

  useEffect(() => {
    Animated.timing(tx, {
      toValue: visible ? 0 : -PANEL_W,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [visible, tx]);

  const onNew = async () => {
    onClose();
    await newChat();
  };
  const onOpen = async (id: string) => {
    onClose();
    await selectSession(id);
  };

  const startRename = (s: SessionSummary) => {
    setRenamingId(s.id);
    setDraft(s.title || '');
  };
  const commitRename = async (s: SessionSummary) => {
    const v = draft.trim();
    setRenamingId(null);
    if (v && v !== s.title) await renameSession(s.id, v);
  };

  const confirmDelete = (s: SessionSummary) =>
    Alert.alert('Delete session', `Delete "${s.title || 'this session'}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteSession(s.id) },
    ]);

  const renderItem = ({ item }: { item: SessionSummary }) => {
    const active = item.id === currentSessionId;
    if (renamingId === item.id) {
      return (
        <View style={[styles.sess, active && styles.sessActive]}>
          <TextInput
            style={styles.rename}
            value={draft}
            onChangeText={setDraft}
            autoFocus
            onSubmitEditing={() => commitRename(item)}
            onBlur={() => commitRename(item)}
            returnKeyType="done"
          />
        </View>
      );
    }
    return (
      <TouchableOpacity
        style={[styles.sess, active && styles.sessActive]}
        activeOpacity={0.7}
        onPress={() => onOpen(item.id)}
        onLongPress={() =>
          Alert.alert(item.title || 'Session', undefined, [
            { text: 'Rename', onPress: () => startRename(item) },
            { text: 'Delete', style: 'destructive', onPress: () => confirmDelete(item) },
            { text: 'Cancel', style: 'cancel' },
          ])
        }>
        <Text style={[styles.sessTitle, active && styles.sessTitleActive]} numberOfLines={1}>
          {item.status === 'active' ? '● ' : ''}
          {item.title || '(untitled)'}
        </Text>
        <Text style={styles.sessWhen}>{fmtAgo(item.last_active)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View style={[styles.panelWrap, { transform: [{ translateX: tx }] }]}>
          <SafeAreaView style={styles.panel} edges={['top', 'bottom']}>
            <View style={styles.brand}>
              <Spark size={22} />
              <Text style={styles.brandText}>PocketHQ</Text>
            </View>

            <TouchableOpacity activeOpacity={0.85} onPress={onNew}>
              <LinearGradient
                colors={brandGradient.colors}
                locations={brandGradient.locations}
                start={brandGradient.start}
                end={brandGradient.end}
                style={styles.newBtn}>
                <Text style={styles.newBtnText}>＋  New chat</Text>
              </LinearGradient>
            </TouchableOpacity>

            <View style={styles.labelRow}>
              <Text style={styles.label}>Sessions</Text>
              {sessions.length > 0 && <Text style={styles.label}>{sessions.length}</Text>}
            </View>

            <FlatList
              style={styles.sessions}
              data={sessions}
              keyExtractor={s => s.id}
              renderItem={renderItem}
              ListEmptyComponent={<Text style={styles.placeholder}>No sessions yet</Text>}
              contentContainerStyle={styles.listContent}
            />

            <CostCard />

            <TouchableOpacity
              style={styles.footerBtn}
              activeOpacity={0.7}
              onPress={() => {
                onClose();
                onOpenSettings();
              }}>
              <Text style={styles.footerText}>⚙  Settings</Text>
            </TouchableOpacity>
          </SafeAreaView>
        </Animated.View>

        <Pressable style={styles.scrim} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  panelWrap: { width: PANEL_W, height: '100%' },
  panel: { flex: 1, backgroundColor: colors.panelSolid, padding: 14, gap: 12 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 2 },
  brandText: { color: colors.ink, fontWeight: '700', fontSize: 17 },
  newBtn: { borderRadius: radius.xl, paddingVertical: 13, alignItems: 'center' },
  newBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  label: { color: colors.dim, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  sessions: { flex: 1, marginHorizontal: -2 },
  listContent: { gap: 6, paddingHorizontal: 2 },
  placeholder: { color: colors.dim, fontSize: 13, paddingHorizontal: 4, opacity: 0.7 },
  sess: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  sessActive: { borderColor: 'rgba(120,140,255,0.4)', backgroundColor: 'rgba(120,140,255,0.10)' },
  sessTitle: { color: colors.dim, fontSize: 13.5 },
  sessTitleActive: { color: colors.ink },
  sessWhen: { color: colors.dim, fontSize: 11, opacity: 0.8, marginTop: 1 },
  rename: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderColor: 'rgba(120,140,255,0.5)',
    borderWidth: 1,
    borderRadius: radius.sm,
    color: colors.ink,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 13,
  },
  footerBtn: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12, paddingHorizontal: 4 },
  footerText: { color: colors.dim, fontSize: 14 },
});

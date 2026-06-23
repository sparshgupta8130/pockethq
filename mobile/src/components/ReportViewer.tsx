import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Markdown from 'react-native-markdown-display';
import { markdownStyles } from './markdownStyles';
import { colors } from '../theme';
import { useApp } from '../state/AppContext';
import { haptic } from '../util/haptics';
import type { Report } from '../api/types';

/**
 * Full-screen viewer for a company's saved deliverable. Fetches the markdown via
 * GET /api/report/<op_id> on open, renders it with the chat's Markdown styles, and offers a
 * native Share. Shows a spinner while fetching and a clear error state on 404 / failure.
 */
export default function ReportViewer({
  report,
  visible,
  onClose,
}: {
  report: Report;
  visible: boolean;
  onClose: () => void;
}) {
  const { client } = useApp();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !client) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    setText(null);
    client
      .getReport(report.op_id)
      .then(md => {
        if (!cancelled) setText(md);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, client, report.op_id]);

  const share = () => {
    if (!text) return;
    haptic.light();
    Share.share({ message: text, title: report.title || 'Report' }).catch(() => {});
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.headBtn}>
            <Text style={styles.close}>✕</Text>
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>
            {report.title || 'Full report'}
          </Text>
          <TouchableOpacity onPress={share} hitSlop={10} style={styles.headBtn} disabled={!text}>
            <Text style={[styles.share, !text && styles.shareOff]}>Share</Text>
          </TouchableOpacity>
        </View>
        {loading && (
          <View style={styles.center}>
            <ActivityIndicator color={colors.blue} />
          </View>
        )}
        {error && (
          <View style={styles.center}>
            <Text style={styles.error}>Couldn’t load this report.</Text>
          </View>
        )}
        {!!text && (
          <ScrollView contentContainerStyle={styles.scroll}>
            <Markdown style={markdownStyles}>{text}</Markdown>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomColor: colors.line,
    borderBottomWidth: 1,
  },
  headBtn: { paddingVertical: 2 },
  close: { color: colors.ink, fontSize: 18, fontWeight: '600' },
  title: { color: colors.ink, fontSize: 16, fontWeight: '700', flex: 1 },
  share: { color: colors.blue, fontSize: 15, fontWeight: '600' },
  shareOff: { color: colors.dim, opacity: 0.5 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { color: colors.dim, fontSize: 14 },
  scroll: { padding: 16, paddingBottom: 40 },
});

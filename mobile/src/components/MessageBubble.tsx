import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Markdown from 'react-native-markdown-display';
import { colors, radius } from '../theme';
import { markdownStyles } from './markdownStyles';
import { copyText } from '../util/clipboard';
import { extractMedia, extractReports } from '../util/media';
import MediaGallery from './MediaGallery';
import ReportViewer from './ReportViewer';
import { useApp } from '../state/AppContext';
import { haptic } from '../util/haptics';
import type { Rating, Report } from '../api/types';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  ts?: string;
  streaming?: boolean;
  opId?: string | null; // present once the turn completed → enables 👍/👎
  cost?: number | null; // turn's true (child-inclusive) cost — shown in the footer
};

function fmtTime(ts?: string): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function MessageBubbleBase({ msg }: { msg: ChatMessage }) {
  const mine = msg.role === 'user';
  const { settings, client } = useApp();
  const [rating, setRating] = useState<Rating | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const copy = () => copyText(msg.content);
  // Split the assistant reply into prose + produced media (image/audio/video) + report refs.
  const { text, items, reports } = useMemo(() => {
    if (mine) return { text: msg.content, items: [], reports: [] as Report[] };
    const m = extractMedia(msg.content);
    const r = extractReports(m.text);
    return { text: r.text, items: m.items, reports: r.reports };
  }, [mine, msg.content]);
  const rate = (r: Rating) => {
    if (!client || !msg.opId || rating) return;
    haptic.light();
    setRating(r); // optimistic
    client.sendFeedback(msg.opId, r).catch(() => setRating(null));
  };
  const showFeedback = !mine && !msg.streaming && !!msg.opId;
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]}>
      <TouchableOpacity
        activeOpacity={0.9}
        onLongPress={copy}
        delayLongPress={300}
        style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
        {mine ? (
          <Text style={styles.userText}>{msg.content}</Text>
        ) : (
          <>
            {!!text && <Markdown style={markdownStyles}>{text}</Markdown>}
            {items.length > 0 && settings && (
              <MediaGallery items={items} baseUrl={settings.baseUrl} token={settings.token} />
            )}
            {reports.map((r, i) => (
              <TouchableOpacity
                key={i}
                style={styles.reportBtn}
                activeOpacity={0.8}
                onPress={() => {
                  haptic.light();
                  setReport(r);
                }}>
                <Text style={styles.reportBtnText}>
                  📄 View full report{reports.length > 1 && r.title ? `: ${r.title}` : ''}
                </Text>
              </TouchableOpacity>
            ))}
            {!text && items.length === 0 && reports.length === 0 && (
              <Markdown style={markdownStyles}>{' '}</Markdown>
            )}
          </>
        )}
      </TouchableOpacity>
      {report && (
        <ReportViewer report={report} visible={!!report} onClose={() => setReport(null)} />
      )}
      {showFeedback && (
        <View style={styles.feedback}>
          <TouchableOpacity onPress={() => rate('up')} hitSlop={8} disabled={!!rating}>
            <Text style={[styles.thumb, rating === 'up' && styles.thumbOn]}>
              {rating === 'up' ? '👍' : '👍🏻'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => rate('down')} hitSlop={8} disabled={!!rating}>
            <Text style={[styles.thumb, rating === 'down' && styles.thumbOn]}>
              {rating === 'down' ? '👎' : '👎🏻'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      {(!!fmtTime(msg.ts) || (!mine && !!msg.cost)) && (
        <View style={styles.metaRow}>
          {!!fmtTime(msg.ts) && <Text style={styles.time}>{fmtTime(msg.ts)}</Text>}
          {!mine && !!msg.cost && <Text style={styles.cost}>${msg.cost.toFixed(2)}</Text>}
        </View>
      )}
    </Animated.View>
  );
}

// memo so streaming one bubble doesn't re-render the whole transcript
export default React.memo(MessageBubbleBase, (a, b) => {
  return (
    a.msg.id === b.msg.id &&
    a.msg.content === b.msg.content &&
    a.msg.streaming === b.msg.streaming &&
    a.msg.ts === b.msg.ts &&
    a.msg.opId === b.msg.opId &&
    a.msg.cost === b.msg.cost
  );
});

const styles = StyleSheet.create({
  row: { marginVertical: 6, maxWidth: '100%' },
  rowMine: { alignItems: 'flex-end' },
  rowTheirs: { alignItems: 'flex-start' },
  feedback: { flexDirection: 'row', gap: 14, marginTop: 4, marginLeft: 6 },
  thumb: { fontSize: 15, opacity: 0.45 },
  thumbOn: { opacity: 1 },
  bubble: { maxWidth: '88%', borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: colors.me, borderTopRightRadius: 4 },
  theirs: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderWidth: 1,
    borderTopLeftRadius: 4,
  },
  userText: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  reportBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(90,141,238,0.14)',
    borderColor: 'rgba(90,141,238,0.4)',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  reportBtnText: { color: colors.blue, fontSize: 13.5, fontWeight: '600' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { color: colors.dim, fontSize: 10.5, marginTop: 3, marginHorizontal: 6, opacity: 0.7 },
  cost: { color: colors.dim, fontSize: 10.5, marginTop: 3, opacity: 0.55 },
});

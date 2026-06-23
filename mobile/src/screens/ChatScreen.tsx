import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, runOnJS } from 'react-native-reanimated';
import {
  useReanimatedKeyboardAnimation,
  useKeyboardHandler,
} from 'react-native-keyboard-controller';
import Backdrop from '../components/Backdrop';
import AppHeader from '../components/AppHeader';
import EmptyState from '../components/EmptyState';
import Composer from '../components/Composer';
import Thinking from '../components/Thinking';
import PipelineStatus from '../components/PipelineStatus';
import ModelBadge from '../components/ModelBadge';
import GatesBanner from '../components/GatesBanner';
import MessageBubble, { type ChatMessage } from '../components/MessageBubble';
import SessionsPanel from './SessionsPanel';
import SettingsScreen from './SettingsScreen';
import { useApp } from '../state/AppContext';
import { openTurnStream, type TurnHandlers, type TurnStream } from '../api/stream';
import type { Report, StageEvent } from '../api/types';
import {
  clearInflight,
  loadInflight,
  saveInflight,
} from '../storage/settings';
import { fmtDay } from '../util/time';
import { haptic } from '../util/haptics';
import { colors } from '../theme';

let SEQ = 0;
const nextId = () => `m${Date.now()}_${SEQ++}`;

export default function ChatScreen() {
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const {
    client,
    settings,
    state,
    currentSessionId,
    refreshState,
    refreshSessions,
    refreshCost,
    refreshEscalations,
    adoptSession,
    sessionExpired,
  } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [stage, setStage] = useState<StageEvent | null>(null);
  const [started, setStarted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const streamRef = useRef<TurnStream | null>(null);
  const assistantIdRef = useRef<string | null>(null);
  const insets = useSafeAreaInsets();
  // Frame-synced keyboard height (react-native-keyboard-controller, via Reanimated). Drives the
  // composer so it tracks the keyboard's slide animation instead of jumping after it settles.
  const { height: kbHeight } = useReanimatedKeyboardAnimation();

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }, []);

  // Bottom padding tracks max(nav-bar inset, live keyboard height) every frame.
  // Math.abs guards against the lib's sign convention (height may be reported negative).
  const bottomPad = useAnimatedStyle(() => ({
    paddingBottom: Math.max(insets.bottom, Math.abs(kbHeight.value)),
  }));

  // Keep the latest message visible as the composer rises with the keyboard.
  useKeyboardHandler(
    {
      onEnd: e => {
        'worklet';
        if (e.height > 0) runOnJS(scrollToEnd)();
      },
    },
    [scrollToEnd],
  );

  // Load the selected session transcript on mount / when the current session changes.
  useEffect(() => {
    (async () => {
      if (!client || !currentSessionId) {
        setMessages([]);
        return;
      }
      try {
        const msgs = await client.getMessages(currentSessionId);
        setMessages(
          msgs.map(m => ({ id: nextId(), role: m.role, content: m.content, ts: m.ts, opId: m.op_id, cost: m.cost })),
        );
        scrollToEnd();
      } catch {
        // fresh session or not loadable — start with a clean transcript
        setMessages([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, currentSessionId]);

  useEffect(() => () => streamRef.current?.close(), []);

  const updateAssistant = useCallback((mut: (m: ChatMessage) => ChatMessage) => {
    const id = assistantIdRef.current;
    if (!id) return;
    setMessages(prev => prev.map(m => (m.id === id ? mut(m) : m)));
  }, []);

  const endTurn = useCallback(() => {
    setBusy(false);
    setProgress('');
    setStage(null);
    assistantIdRef.current = null;
    clearInflight();
  }, []);

  // Attach the streaming UI to a durable turn (by op id) — used both when sending and when
  // reattaching to a turn that ran while the app was backgrounded. The server replays the
  // backlog on connect, so a fresh `acc` reconstructs the full reply either way.
  const attach = useCallback(
    (opId: string, aId: string) => {
      if (!settings) return;
      assistantIdRef.current = aId;
      let acc = '';
      let sawText = false;
      const reportRefs: Report[] = [];
      const handlers: TurnHandlers = {
        onText: delta => {
          acc += delta;
          if (!sawText) {
            sawText = true;
            setStarted(true);
          }
          updateAssistant(m => ({ ...m, content: acc }));
          scrollToEnd();
        },
        onProgress: t => setProgress(t),
        onStage: ev => setStage(ev),
        onReport: items => reportRefs.push(...items),
        onError: t => {
          acc += (acc ? '\n\n' : '') + `⚠️ ${t}`;
          updateAssistant(m => ({ ...m, content: acc }));
        },
        onDone: (sessionId, cost) => {
          // Append the report fence the moment the turn finishes so "View full report" shows
          // immediately on a fresh turn — the backend persists the same fence for reloads.
          const fence = reportRefs.length
            ? `\n\n\`\`\`report\n${JSON.stringify(reportRefs)}\n\`\`\``
            : '';
          updateAssistant(m => ({
            ...m,
            content: (acc || '_(no reply)_') + fence,
            streaming: false,
            ts: new Date().toISOString(),
            cost: cost ?? m.cost,
          }));
          endTurn();
          if (sessionId) adoptSession(sessionId);
          refreshState();
          refreshSessions();
          scrollToEnd();
        },
        onFail: msg => {
          if (msg === 'unauthorized') {
            sessionExpired();
            return;
          }
          updateAssistant(m => ({
            ...m,
            content: (acc ? acc + '\n\n' : '') + `⚠️ ${msg}`,
            streaming: false,
          }));
          endTurn();
        },
      };
      streamRef.current = openTurnStream(settings.baseUrl, settings.token, opId, handlers);
    },
    [settings, updateAssistant, scrollToEnd, endTurn, adoptSession, refreshState, refreshSessions, sessionExpired],
  );

  const send = useCallback(
    async (text: string) => {
      if (!client || !settings || busy) return;
      haptic.light();
      setBusy(true);
      setStarted(false);
      setProgress('');
      setStage(null);

      const userMsg: ChatMessage = {
        id: nextId(),
        role: 'user',
        content: text,
        ts: new Date().toISOString(),
      };
      const aId = nextId();
      const assistantMsg: ChatMessage = { id: aId, role: 'assistant', content: '', streaming: true };
      setMessages(prev => [...prev, userMsg, assistantMsg]);
      assistantIdRef.current = aId;
      scrollToEnd();

      try {
        const { op_id, session_id } = await client.startTurn(text);
        await saveInflight({ opId: op_id, sessionId: session_id });
        updateAssistant(m => ({ ...m, opId: op_id })); // enables 👍/👎 once it finishes
        attach(op_id, aId);
      } catch (e: any) {
        if (e?.name === 'UnauthorizedError') {
          sessionExpired();
          return;
        }
        updateAssistant(m => ({
          ...m,
          content: '⚠️ couldn’t start the turn — try again.',
          streaming: false,
        }));
        endTurn();
      }
    },
    [client, settings, busy, attach, scrollToEnd, sessionExpired, updateAssistant, endTurn],
  );

  // Reattach on foreground: a turn may have finished (or still be running) while backgrounded.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active' || !client) return;
      (async () => {
        const inflight = await loadInflight();
        if (!inflight) return;
        if (assistantIdRef.current) return; // already streaming it in this session
        try {
          const snap = await client.getTurn(inflight.opId);
          if (snap.status === 'running') {
            const aId = nextId();
            setMessages(prev => [
              ...prev,
              { id: aId, role: 'assistant', content: '', streaming: true, opId: inflight.opId },
            ]);
            setBusy(true);
            attach(inflight.opId, aId);
          } else {
            // finished while away — reconcile from the persisted transcript
            await clearInflight();
            if (snap.session_id) adoptSession(snap.session_id);
            await refreshState();
            await refreshSessions();
          }
        } catch {
          await clearInflight();
        }
      })();
    });
    return () => sub.remove();
  }, [client, attach, adoptSession, refreshState, refreshSessions]);

  const onRefresh = useCallback(async () => {
    if (!client) return;
    setRefreshing(true);
    try {
      await Promise.all([refreshState(), refreshSessions(), refreshCost(), refreshEscalations()]);
      if (currentSessionId) {
        const msgs = await client.getMessages(currentSessionId);
        setMessages(msgs.map(m => ({ id: nextId(), role: m.role, content: m.content, ts: m.ts, opId: m.op_id, cost: m.cost })));
      }
    } catch {
      /* ignore refresh errors */
    } finally {
      setRefreshing(false);
    }
  }, [client, currentSessionId, refreshState, refreshSessions, refreshCost, refreshEscalations]);

  const renderItem = useCallback(
    ({ item, index }: { item: ChatMessage; index: number }) => {
      // Day divider when the calendar day changes (or at the top of the transcript).
      const prev = index > 0 ? messages[index - 1] : undefined;
      const day = fmtDay(item.ts);
      const showDivider = !!day && day !== fmtDay(prev?.ts);

      // The streaming assistant bubble with no text yet shows the live pipeline checklist when a
      // company is running (a `stage` snapshot has arrived), else the single-line Thinking orb.
      const body =
        item.streaming && !item.content ? (
          <View style={styles.thinkWrap}>
            {stage ? (
              <PipelineStatus stage={stage} />
            ) : (
              <Thinking text={progress || 'Jarvis is thinking…'} />
            )}
          </View>
        ) : (
          <View>
            <MessageBubble msg={item} />
            {item.streaming && !!progress && started && (
              <Text style={styles.progress}>{progress}</Text>
            )}
          </View>
        );

      return (
        <View>
          {showDivider && (
            <View style={styles.divider}>
              <Text style={styles.dividerText}>{day}</Text>
            </View>
          )}
          {body}
        </View>
      );
    },
    [progress, started, messages, stage],
  );

  return (
    <Backdrop>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <AppHeader
          title={state?.assistant || 'Jarvis'}
          onMenu={() => setSessionsOpen(true)}
          right={<ModelBadge />}
        />
        <GatesBanner />
        <Animated.View style={[styles.flex, bottomPad]}>
          {messages.length === 0 ? (
            <EmptyState onChip={send} />
          ) : (
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={m => m.id}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              onContentSizeChange={scrollToEnd}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.dim}
                  colors={[colors.blue]}
                  progressBackgroundColor={colors.panelSolid}
                />
              }
            />
          )}
          <Composer onSend={send} disabled={busy} />
        </Animated.View>
      </SafeAreaView>

      <SessionsPanel
        visible={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <Modal
        visible={settingsOpen}
        animationType="slide"
        onRequestClose={() => setSettingsOpen(false)}>
        <SettingsScreen onDone={() => setSettingsOpen(false)} />
      </Modal>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  listContent: { paddingHorizontal: 14, paddingVertical: 12 },
  thinkWrap: { paddingVertical: 8, paddingHorizontal: 4 },
  progress: { color: colors.dim, fontSize: 12, marginLeft: 6, marginTop: 2, opacity: 0.8 },
  divider: { alignItems: 'center', marginVertical: 10 },
  dividerText: {
    color: colors.dim,
    fontSize: 11,
    backgroundColor: colors.card,
    overflow: 'hidden',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
});

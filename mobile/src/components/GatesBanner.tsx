import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { colors, radius } from '../theme';
import { useApp } from '../state/AppContext';
import { fmtDay, fmtTime } from '../util/time';
import { haptic } from '../util/haptics';
import type { Escalation } from '../api/types';

function Gate({ g }: { g: Escalation }) {
  const { client, resolveEscalation } = useApp();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [building, setBuilding] = useState(false);
  const [buildMsg, setBuildMsg] = useState<string | null>(null);
  // A Builder handoff: ▶ BUILD starts an interactive build session on the host so you can steer
  // it without a terminal. We can launch it when the gate carries the build op id.
  const handoff = g.kind === 'handoff';
  const canBuild = handoff && !!g.operation_id && !!client;
  const meta = [g.source ? `source: ${g.source}` : '', g.ts ? `${fmtDay(g.ts)} ${fmtTime(g.ts)}` : '']
    .filter(Boolean)
    .join(' · ');

  const resolve = (decision: 'approve' | 'dismiss') => {
    if (decision === 'approve') haptic.success();
    else haptic.light();
    resolveEscalation(g.id, decision, note.trim() || undefined);
    setNote('');
  };

  const build = async () => {
    if (!client || !g.operation_id || building) return;
    haptic.success();
    setBuilding(true);
    setBuildMsg('Starting the build session on the host…');
    try {
      const res = await client.launchBuild(g.operation_id);
      if (res.ok) {
        setBuildMsg(res.hint || 'Started — connect to the host session to steer it.');
        resolveEscalation(g.id, 'approve', note.trim() || undefined); // gate done; build is live
      } else {
        setBuildMsg(res.message || res.error || 'Could not start the build.');
      }
    } catch {
      setBuildMsg('Could not reach the host to start the build.');
    } finally {
      setBuilding(false);
    }
  };

  return (
    <View style={styles.gate}>
      <TouchableOpacity style={styles.head} activeOpacity={0.7} onPress={() => setOpen(o => !o)}>
        <Text style={styles.tag}>Needs you</Text>
        <Text style={styles.kind}>{g.kind}</Text>
        <Text style={styles.msg} numberOfLines={open ? undefined : 1}>
          {g.message}
        </Text>
        <Text style={styles.caret}>{open ? '▾' : '▸'}</Text>
      </TouchableOpacity>
      {open && (
        <View style={styles.body}>
          {!!meta && <Text style={styles.meta}>{meta}</Text>}
          {handoff && (
            <Text style={styles.hint}>
              {canBuild
                ? 'Tap ▶ Build to start it on the host, then connect to the build session to steer it. Any note below is saved with the handoff.'
                : 'This build runs as an interactive session on the host. Add any instructions below — they’ll be saved and waiting when you start it.'}
              {g.operation_id ? ` (op ${g.operation_id})` : ''}
            </Text>
          )}
          {!!buildMsg && <Text style={styles.buildMsg}>{buildMsg}</Text>}
          <TextInput
            style={styles.note}
            value={note}
            onChangeText={setNote}
            placeholder="Add a note / instructions (optional)"
            placeholderTextColor={colors.dim}
            multiline
          />
          <View style={styles.acts}>
            {canBuild && (
              <TouchableOpacity
                style={[styles.btn, styles.build]}
                onPress={build}
                disabled={building}>
                <Text style={styles.buildText}>{building ? 'Starting…' : '▶ Build on host'}</Text>
              </TouchableOpacity>
            )}
            {!canBuild && (
              <TouchableOpacity style={[styles.btn, styles.approve]} onPress={() => resolve('approve')}>
                <Text style={styles.approveText}>{handoff ? 'Looks good →' : 'Approve'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[styles.btn, styles.dismiss]} onPress={() => resolve('dismiss')}>
              <Text style={styles.dismissText}>{handoff ? 'Not now' : 'Dismiss'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

export default function GatesBanner() {
  const { escalations } = useApp();
  if (!escalations.length) return null;
  return (
    <View style={styles.wrap}>
      {escalations.map(g => (
        <Gate key={g.id} g={g} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 14, gap: 8, paddingTop: 8 },
  gate: {
    backgroundColor: 'rgba(224,163,46,0.1)',
    borderColor: colors.warn,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: 11,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tag: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    backgroundColor: colors.warn,
    color: '#1a1300',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  kind: { color: colors.ink, fontWeight: '700', textTransform: 'capitalize', fontSize: 13 },
  msg: { color: colors.dim, fontSize: 13, flex: 1 },
  caret: { color: colors.dim, fontSize: 12 },
  body: { marginTop: 8, gap: 8 },
  meta: { color: colors.dim, fontSize: 11, opacity: 0.8 },
  hint: { color: colors.dim, fontSize: 12, lineHeight: 17 },
  note: {
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.ink,
    fontSize: 13,
    minHeight: 38,
    maxHeight: 120,
  },
  buildMsg: { color: colors.ok, fontSize: 12, lineHeight: 17 },
  acts: { flexDirection: 'row', gap: 8 },
  btn: { borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 16 },
  approve: { backgroundColor: colors.ok },
  approveText: { color: '#06231a', fontWeight: '700', fontSize: 13 },
  build: { backgroundColor: colors.ok },
  buildText: { color: '#06231a', fontWeight: '700', fontSize: 13 },
  dismiss: { backgroundColor: 'rgba(255,255,255,0.08)' },
  dismissText: { color: colors.ink, fontWeight: '600', fontSize: 13 },
});

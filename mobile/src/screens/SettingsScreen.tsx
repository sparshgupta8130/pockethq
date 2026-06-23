import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Backdrop from '../components/Backdrop';
import Spark from '../components/Spark';
import { brandGradient, colors, radius } from '../theme';
import { DEFAULT_BASE_URL } from '../storage/settings';
import { UnauthorizedError } from '../api/client';
import { useApp } from '../state/AppContext';

export default function SettingsScreen({ onDone }: { onDone?: () => void }) {
  const { connect, settings, signOut, status, reauth } = useApp();
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl || DEFAULT_BASE_URL);
  const [token, setToken] = useState(settings?.token || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (busy) return;
    setErr('');
    if (!token.trim()) {
      setErr('Enter your access token.');
      return;
    }
    setBusy(true);
    try {
      await connect(baseUrl, token);
      onDone?.();
    } catch (e: any) {
      if (e instanceof UnauthorizedError) setErr('That token was rejected — try again.');
      else setErr('Could not reach the backend. Check the base URL and your network.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {!!onDone && (
            <TouchableOpacity style={styles.close} onPress={onDone} hitSlop={12}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          )}
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.head}>
              <Spark size={44} />
              <Text style={styles.title}>
                {reauth ? 'Reconnect to PocketHQ' : 'Connect to PocketHQ'}
              </Text>
              <Text style={styles.sub}>
                {reauth
                  ? 'Your session needs re-authenticating. Your saved token is filled in below — just tap Connect (or paste a new one).'
                  : 'Point the app at your backend and paste the access token. Stored encrypted on this device.'}
              </Text>
            </View>

            <Text style={styles.label}>Base URL</Text>
            <TextInput
              style={styles.input}
              value={baseUrl}
              onChangeText={setBaseUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={DEFAULT_BASE_URL}
              placeholderTextColor={colors.dim}
            />

            <Text style={styles.label}>Access token</Text>
            <TextInput
              style={styles.input}
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="API access token"
              placeholderTextColor={colors.dim}
            />

            {!!err && <Text style={styles.err}>{err}</Text>}

            <TouchableOpacity activeOpacity={0.85} onPress={submit} disabled={busy}>
              <LinearGradient
                colors={brandGradient.colors}
                locations={brandGradient.locations}
                start={brandGradient.start}
                end={brandGradient.end}
                style={styles.btn}>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnText}>Connect</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            {status === 'ready' && (
              <TouchableOpacity onPress={signOut} style={styles.signout}>
                <Text style={styles.signoutText}>Sign out / change token</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  close: { position: 'absolute', top: 8, right: 16, zIndex: 2, padding: 6 },
  closeText: { color: colors.dim, fontSize: 20 },
  scroll: { padding: 24, gap: 12, flexGrow: 1, justifyContent: 'center' },
  head: { alignItems: 'center', gap: 10, marginBottom: 14 },
  title: { color: colors.ink, fontSize: 22, fontWeight: '700' },
  sub: { color: colors.dim, fontSize: 13.5, textAlign: 'center', lineHeight: 20 },
  label: {
    color: colors.dim,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 6,
  },
  input: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.md,
    color: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  err: { color: colors.badSoft, fontSize: 13 },
  btn: { borderRadius: radius.xl, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  signout: { alignItems: 'center', paddingVertical: 12 },
  signoutText: { color: colors.dim, fontSize: 13 },
});

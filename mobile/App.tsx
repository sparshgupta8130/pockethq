/**
 * PocketHQ — native command center for the PocketHQ agent backend.
 * @format
 */
import React from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import ChatScreen from './src/screens/ChatScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { AppProvider, useApp } from './src/state/AppContext';
import { colors } from './src/theme';

function Root() {
  const { status } = useApp();
  if (status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.blue} size="large" />
      </View>
    );
  }
  if (status === 'needsAuth') {
    return <SettingsScreen />;
  }
  // Single-screen app: ChatScreen hosts the sessions panel + settings as modals.
  return <ChatScreen />;
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.flex}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
          <AppProvider>
            <Root />
          </AppProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});

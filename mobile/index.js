/**
 * @format
 */

// react-native-gesture-handler must be the very first import (drawer/gestures).
import 'react-native-gesture-handler';
import { AppRegistry } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import App from './App';
import { name as appName } from './app.json';

// Required by RNFirebase: a background/quit handler must be registered at module load. Our
// pushes carry a `notification` block, so the system tray displays them automatically and the
// tap is handled by wirePushDeepLink — this handler just needs to exist (no-op).
messaging().setBackgroundMessageHandler(async () => {});

AppRegistry.registerComponent(appName, () => App);

import { PermissionsAndroid, Platform } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import type { ApiClient } from '../api/client';

/**
 * Register this device for FCM and report its token to the backend. Best-effort: any failure
 * (permission denied, no Play Services, backend unreachable) is swallowed — push is additive,
 * the app works without it.
 */
export async function registerForPush(client: ApiClient): Promise<void> {
  try {
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
    }
    await messaging().requestPermission();
    const token = await messaging().getToken();
    if (token) {
      await client.registerPushToken(token).catch(() => {});
    }
  } catch {
    /* push is best-effort */
  }
}

/** Re-register when FCM rotates the token. Returns an unsubscribe fn. */
export function onPushTokenRefresh(client: ApiClient): () => void {
  return messaging().onTokenRefresh(token => {
    client.registerPushToken(token).catch(() => {});
  });
}

/**
 * Route a notification tap to its session. Handles both the app-from-background case
 * (onNotificationOpenedApp) and the app-from-quit case (getInitialNotification).
 * Returns an unsubscribe fn for the former.
 */
export function wirePushDeepLink(open: (sessionId: string) => void): () => void {
  const take = (data: { [k: string]: string | object } | undefined) => {
    const sid = data?.session_id;
    if (typeof sid === 'string' && sid) open(sid);
  };
  messaging()
    .getInitialNotification()
    .then(msg => take(msg?.data))
    .catch(() => {});
  return messaging().onNotificationOpenedApp(msg => take(msg?.data));
}

import ReactNativeHapticFeedback, {
  type HapticFeedbackTypes,
} from 'react-native-haptic-feedback';

const opts = { enableVibrateFallback: true, ignoreAndroidSystemSettings: false };

function trigger(type: HapticFeedbackTypes) {
  try {
    ReactNativeHapticFeedback.trigger(type, opts);
  } catch {
    /* haptics are best-effort */
  }
}

export const haptic = {
  light: () => trigger('impactLight' as HapticFeedbackTypes),
  medium: () => trigger('impactMedium' as HapticFeedbackTypes),
  success: () => trigger('notificationSuccess' as HapticFeedbackTypes),
};

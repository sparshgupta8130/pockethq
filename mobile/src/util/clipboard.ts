import { ToastAndroid } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';

export function copyText(text: string): void {
  Clipboard.setString(text);
  ToastAndroid.show('Copied', ToastAndroid.SHORT);
}

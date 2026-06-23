import { StyleSheet } from 'react-native';
import { colors } from '../theme';

// Styles for react-native-markdown-display, themed to match the web chat.
export const markdownStyles = StyleSheet.create({
  body: { color: colors.ink, fontSize: 15, lineHeight: 23 },
  paragraph: { marginTop: 0, marginBottom: 10, flexWrap: 'wrap' },
  heading1: { color: colors.ink, fontSize: 20, fontWeight: '700', marginBottom: 6 },
  heading2: { color: colors.ink, fontSize: 18, fontWeight: '700', marginBottom: 6 },
  heading3: { color: colors.ink, fontSize: 16, fontWeight: '700', marginBottom: 4 },
  strong: { fontWeight: '700', color: colors.ink },
  em: { fontStyle: 'italic' },
  link: { color: colors.blue },
  bullet_list: { marginBottom: 8 },
  ordered_list: { marginBottom: 8 },
  list_item: { marginVertical: 2 },
  code_inline: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    color: '#e6e1ff',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    fontFamily: 'monospace',
    fontSize: 13.5,
  },
  code_block: {
    backgroundColor: 'rgba(0,0,0,0.4)',
    color: '#e6e1ff',
    borderRadius: 10,
    padding: 12,
    fontFamily: 'monospace',
    fontSize: 13,
  },
  fence: {
    backgroundColor: 'rgba(0,0,0,0.4)',
    color: '#e6e1ff',
    borderRadius: 10,
    padding: 12,
    fontFamily: 'monospace',
    fontSize: 13,
  },
  blockquote: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderLeftColor: colors.g2,
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 8,
  },
  hr: { backgroundColor: colors.line, height: 1, marginVertical: 10 },
  table: { borderColor: colors.line, borderWidth: 1, borderRadius: 8, marginBottom: 8 },
  th: { padding: 6, fontWeight: '700', color: colors.ink },
  td: { padding: 6, borderColor: colors.line },
});

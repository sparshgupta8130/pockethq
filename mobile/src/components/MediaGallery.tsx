import React, { useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Video from 'react-native-video';
import { mediaUri, type MediaItem } from '../util/media';
import { colors, radius } from '../theme';

// Generated assets (image/audio/video) rendered inline under an assistant reply. Every request
// carries the bearer header — the /api/media endpoint is token-gated.
export default function MediaGallery({
  items,
  baseUrl,
  token,
}: {
  items: MediaItem[];
  baseUrl: string;
  token: string;
}) {
  const headers = { Authorization: 'Bearer ' + token.trim() };
  return (
    <View style={styles.wrap}>
      {items.map((it, i) => {
        const uri = mediaUri(baseUrl, it.path);
        const source = { uri, headers };
        if (it.kind === 'image') {
          return <ImageTile key={i} source={source} alt={it.alt} />;
        }
        if (it.kind === 'video') {
          return (
            <View key={i} style={styles.videoBox}>
              <Video
                source={source}
                style={styles.video}
                controls
                paused
                resizeMode="contain"
              />
            </View>
          );
        }
        // audio
        return (
          <View key={i} style={styles.audioBox}>
            <Text style={styles.audioLabel}>♪ {it.alt || 'audio'}</Text>
            <Video source={source} style={styles.audio} controls paused />
          </View>
        );
      })}
    </View>
  );
}

function ImageTile({
  source,
  alt,
}: {
  source: { uri: string; headers: Record<string, string> };
  alt?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)}>
        <Image source={source} style={styles.image} resizeMode="cover" accessibilityLabel={alt} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.lightbox} onPress={() => setOpen(false)}>
          <Image source={source} style={styles.full} resizeMode="contain" accessibilityLabel={alt} />
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8, gap: 8 },
  image: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  videoBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  video: { width: '100%', height: '100%' },
  audioBox: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  audioLabel: { color: colors.dim, fontSize: 12, marginBottom: 4 },
  audio: { width: '100%', height: 44 },
  lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
});

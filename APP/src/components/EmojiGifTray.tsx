import React, { useMemo, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { Ionicons, ScrollView, Text, TextInput, TouchableOpacity, View } from './ThemedPrimitives';
import { palette } from '../constants/theme';

export interface GifChoice {
  id: string;
  label: string;
  tags: string;
  url: string;
}

const EMOJI_GROUPS: { key: string; icon: string; items: string[] }[] = [
  {
    key: 'Popular',
    icon: '😀',
    items: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '😉', '😊', '😇',
      '🥰', '😍', '🤩', '😘', '😋', '😜', '🤪', '🤗', '🤭', '🤫', '🤔', '😏',
      '😌', '😔', '😴', '🥳', '😎', '🤓', '🥺', '😭', '😤', '🤯', '😳', '🫠',
    ],
  },
  {
    key: 'Love',
    icon: '❤️',
    items: [
      '❤️', '🩷', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💕', '💞', '💓',
      '💗', '💖', '💘', '💝', '💟', '❣️', '💌', '🫶', '🌹', '🌷', '🌸', '💐',
      '💋', '🫂', '✨', '💫', '🦋', '🌙', '⭐', '🔥',
    ],
  },
  {
    key: 'Gestures',
    icon: '👋',
    items: [
      '👋', '🤚', '✋', '👌', '🤌', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👍',
      '👎', '👏', '🙌', '🫶', '👐', '🤝', '🙏', '💪', '👀', '💅', '💃', '🕺',
    ],
  },
  {
    key: 'Fun',
    icon: '🎉',
    items: [
      '🎉', '🎊', '🎈', '🎁', '🏆', '🎯', '🎮', '🎧', '🎵', '🎶', '🎤', '🎬',
      '📸', '🎨', '✈️', '🏖️', '⛰️', '🚗', '🚀', '🌈', '☀️', '☔', '⚡', '💯',
    ],
  },
  {
    key: 'Food',
    icon: '☕',
    items: [
      '☕', '🧋', '🍵', '🍕', '🍔', '🍟', '🌮', '🍜', '🍣', '🍛', '🍩', '🍪',
      '🎂', '🍰', '🧁', '🍫', '🍦', '🍓', '🥭', '🍉', '🥂', '🍻', '🍿', '🥨',
    ],
  },
];

const CURATED_GIFS: GifChoice[] = [
  { id: 'hi', label: 'Hey there!', tags: 'hi hello wave hey greet', url: 'https://media.giphy.com/media/ASd0Ukj0y3qMM/giphy.gif' },
  { id: 'laugh', label: 'LOL Laughing', tags: 'lol laugh funny haha', url: 'https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif' },
  { id: 'heart', label: 'Sending Love', tags: 'love heart romance cute', url: 'https://media.giphy.com/media/l4pTdcifPZLpDjL1e/giphy.gif' },
  { id: 'blush', label: 'Blushing', tags: 'blush shy cute smile', url: 'https://media.giphy.com/media/DURbX7oesHiaA/giphy.gif' },
  { id: 'dance', label: 'Happy Dance', tags: 'dance party happy vibe', url: 'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif' },
  { id: 'hug', label: 'Big Hug', tags: 'hug warm care love', url: 'https://media.giphy.com/media/3M4NpbLCTxBqU/giphy.gif' },
  { id: 'thumbsup', label: 'Awesome!', tags: 'thumbs up ok yes nice cool', url: 'https://media.giphy.com/media/111ebonMs90YLu/giphy.gif' },
  { id: 'wink', label: 'Wink', tags: 'wink flirt smile playful', url: 'https://media.giphy.com/media/6ra84Uso2hoir3YCgb/giphy.gif' },
  { id: 'mindblown', label: 'Mind Blown', tags: 'wow omg mind blown shocked', url: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif' },
  { id: 'cheers', label: 'Cheers!', tags: 'cheers celebrate toast coffee', url: 'https://media.giphy.com/media/BPJmthQ3YRwD6QqcVD/giphy.gif' },
  { id: 'clap', label: 'Bravo!', tags: 'clap applause bravo nice', url: 'https://media.giphy.com/media/l3q2XhfQ8oCkm1Ts4/giphy.gif' },
  { id: 'coffee', label: 'Coffee Time', tags: 'coffee morning tea chill', url: 'https://media.giphy.com/media/3oriO04qxVReM5rJEA/giphy.gif' },
  { id: 'cute', label: 'So Cute', tags: 'cute aww puppy cat sweet', url: 'https://media.giphy.com/media/MDJ9IbxxvDUQM/giphy.gif' },
  { id: 'excited', label: 'So Excited', tags: 'excited yay happy party', url: 'https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif' },
  { id: 'goodnight', label: 'Good Night', tags: 'night sleep goodnight bye', url: 'https://media.giphy.com/media/mguPrVJAnEHIY/giphy.gif' },
  { id: 'bye', label: 'See You!', tags: 'bye wave goodbye later', url: 'https://media.giphy.com/media/42D3CxaINsAFemFuId/giphy.gif' },
];

interface Props {
  compact?: boolean;
  onSelectEmoji: (emoji: string) => void;
  onBackspace: () => void;
  onSelectGif: (gif: GifChoice) => void;
  onClose: () => void;
}

export default function EmojiGifTray({ compact = false, onSelectEmoji, onBackspace, onSelectGif, onClose }: Props) {
  const [tab, setTab] = useState<'emoji' | 'gif'>('emoji');
  const [emojiGroup, setEmojiGroup] = useState(EMOJI_GROUPS[0].key);
  const [gifQuery, setGifQuery] = useState('');

  const activeGroup = EMOJI_GROUPS.find((g) => g.key === emojiGroup) ?? EMOJI_GROUPS[0];
  const filteredGifs = useMemo(() => {
    const q = gifQuery.trim().toLowerCase();
    if (!q) return CURATED_GIFS;
    return CURATED_GIFS.filter((g) => `${g.label} ${g.tags}`.toLowerCase().includes(q));
  }, [gifQuery]);

  return (
    <View style={[styles.tray, compact && { height: 210 }]}>
      <View style={styles.topBar}>
        <View style={styles.modeSwitch}>
          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'emoji' }}
            onPress={() => setTab('emoji')}
            style={[styles.modeBtn, tab === 'emoji' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, tab === 'emoji' && styles.modeTextActive]}>😀 Emojis</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'gif' }}
            onPress={() => setTab('gif')}
            style={[styles.modeBtn, tab === 'gif' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, tab === 'gif' && styles.modeTextActive]}>GIFs</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.topActions}>
          {tab === 'emoji' && (
            <TouchableOpacity accessibilityLabel="Delete last character" onPress={onBackspace} style={styles.iconBtn}>
              <Ionicons name="backspace-outline" size={19} color={palette.inkSoft} />
            </TouchableOpacity>
          )}
          <TouchableOpacity accessibilityLabel="Close emoji and GIF picker" onPress={onClose} style={styles.iconBtn}>
            <Ionicons name="close" size={19} color={palette.inkSoft} />
          </TouchableOpacity>
        </View>
      </View>

      {tab === 'emoji' ? (
        <>
          <View style={styles.catRow}>
            {EMOJI_GROUPS.map((group) => (
              <TouchableOpacity
                key={group.key}
                onPress={() => setEmojiGroup(group.key)}
                style={[styles.catChip, emojiGroup === group.key && styles.catChipActive]}
              >
                <Text style={styles.catIcon}>{group.icon}</Text>
                <Text style={[styles.catLabel, emojiGroup === group.key && styles.catLabelActive]}>{group.key}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.emojiGrid} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false}>
            {activeGroup.items.map((emoji) => (
              <TouchableOpacity
                key={emoji}
                activeOpacity={0.65}
                onPress={() => onSelectEmoji(emoji)}
                style={styles.emojiCell}
              >
                <Text style={styles.emojiChar}>{emoji}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      ) : (
        <>
          <View style={styles.gifSearchWrap}>
            <Ionicons name="search" size={15} color={palette.inkMuted} />
            <TextInput
              value={gifQuery}
              onChangeText={setGifQuery}
              placeholder="Search GIFs (hi, love, laugh, dance...)"
              placeholderTextColor={palette.inkMuted}
              style={styles.gifSearchInput}
            />
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.gifGrid} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false}>
            {filteredGifs.map((gif) => (
              <TouchableOpacity
                key={gif.id}
                activeOpacity={0.82}
                onPress={() => onSelectGif(gif)}
                style={styles.gifCard}
              >
                <Image source={{ uri: gif.url }} style={styles.gifImg} resizeMode="cover" />
                <View style={styles.gifLabelPill}>
                  <Text style={styles.gifLabelText} numberOfLines={1}>{gif.label}</Text>
                </View>
              </TouchableOpacity>
            ))}
            {filteredGifs.length === 0 && (
              <Text style={styles.emptyGif}>No matching GIFs — try "hi", "love", or "laugh".</Text>
            )}
          </ScrollView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    height: 272,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: palette.line,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: palette.line,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: palette.surfaceAlt,
    borderRadius: 14,
    padding: 3,
    gap: 4,
  },
  modeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 11,
  },
  modeBtnActive: { backgroundColor: palette.coral },
  modeText: { color: palette.inkSoft, fontSize: 11, fontWeight: '800' },
  modeTextActive: { color: '#FFFFFF', fontWeight: '900' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catRow: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  catChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: palette.surfaceAlt,
  },
  catChipActive: { backgroundColor: palette.coralSoft },
  catIcon: { fontSize: 13 },
  catLabel: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '800' },
  catLabelActive: { color: palette.coral, fontWeight: '900' },
  scroll: { flex: 1 },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
    paddingBottom: 14,
  },
  emojiCell: {
    width: '12.5%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChar: { fontSize: 24 },
  gifSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 12,
    marginVertical: 7,
    paddingHorizontal: 11,
    height: 36,
    borderRadius: 14,
    backgroundColor: palette.surfaceAlt,
  },
  gifSearchInput: { flex: 1, height: '100%', color: palette.ink, fontSize: 11.5 },
  gifGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 10,
    paddingBottom: 14,
    gap: 8,
  },
  gifCard: {
    width: '48.2%',
    height: 104,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: palette.surfaceAlt,
    borderWidth: 1,
    borderColor: palette.line,
  },
  gifImg: { width: '100%', height: '100%' },
  gifLabelPill: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    backgroundColor: 'rgba(20, 8, 16, 0.72)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  gifLabelText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  emptyGif: { width: '100%', textAlign: 'center', color: palette.inkMuted, fontSize: 11, marginTop: 22 },
});


import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import { palette } from '../constants/theme';
import * as api from '../lib/api';
import type { BlockedPartner } from '../types/chat';

interface Props {
  onBack: () => void;
  onUnblocked?: () => void;
}

export default function BlockedUsersScreen({ onBack, onUnblocked }: Props) {
  const insets = useSafeAreaInsets();
  const [blocked, setBlocked] = useState<BlockedPartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setBlocked(await api.getBlockedUsers());
    } catch (error) {
      if (!silent) Alert.alert('Could not load blocked users', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useLiveRefresh(() => load(true));

  useEffect(() => { void load(); }, [load]);

  const handleUnblock = (person: BlockedPartner) => {
    Alert.alert(
      `Unblock ${person.name}?`,
      `${person.name} will be able to appear in discovery, match with you, or send friend requests again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: () => {
            setBusyId(person.id);
            void api.unblockUser(person.id)
              .then(() => {
                setBlocked((current) => current.filter((item) => item.id !== person.id));
                onUnblocked?.();
              })
              .catch((error) => Alert.alert('Could not unblock', error instanceof Error ? error.message : 'Please try again.'))
              .finally(() => setBusyId(null));
          },
        },
      ]
    );
  };

  const filtered = blocked.filter((item) =>
    `${item.name} ${item.country} ${item.bloomId ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>SAFETY CONTROLS</Text>
          <Text style={styles.title}>Blocked Users</Text>
        </View>
        <View style={styles.countPill}>
          <Text style={styles.countText}>{blocked.length}</Text>
        </View>
      </View>

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={palette.inkMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search blocked users"
          placeholderTextColor={palette.inkMuted}
          style={styles.searchInput}
        />
      </View>

      <ScrollView
        contentContainerStyle={[styles.list, !filtered.length && styles.emptyContainer]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.empty}>
            <Ionicons name="shield-outline" size={32} color={palette.coral} />
            <Text style={styles.emptyTitle}>Loading blocked list…</Text>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="shield-checkmark-outline" size={28} color={palette.mint} />
            </View>
            <Text style={styles.emptyTitle}>{query ? 'No matching blocked users' : 'No blocked users'}</Text>
            <Text style={styles.emptyText}>
              {query
                ? 'Try a different name or Bloom ID.'
                : 'Anyone you block in chats or profiles will appear here so you can unblock them anytime.'}
            </Text>
          </View>
        ) : (
          filtered.map((person) => (
            <View key={person.id} style={styles.card}>
              <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{person.name}, {person.age}</Text>
                  <Text style={styles.flag}>{person.originFlag || person.flag}</Text>
                </View>
                <Text style={styles.meta}>
                  {person.originCountry || person.country} · Blocked {new Date(person.blockedAt).toLocaleDateString()}
                </Text>
              </View>
              <TouchableOpacity
                disabled={busyId === person.id}
                onPress={() => handleUnblock(person)}
                style={[styles.unblockBtn, busyId === person.id && { opacity: 0.5 }]}
              >
                <Ionicons name="lock-open-outline" size={15} color={palette.coral} />
                <Text style={styles.unblockText}>{busyId === person.id ? '...' : 'Unblock'}</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
  countPill: { minWidth: 32, height: 32, borderRadius: 16, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  countText: { color: palette.coral, fontSize: 12, fontWeight: '900' },
  search: { marginHorizontal: 18, marginTop: 15, height: 44, borderRadius: 22, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  searchInput: { flex: 1, color: palette.ink, fontSize: 12 },
  list: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 28, gap: 10 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 28, paddingBottom: 60 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: '900', marginTop: 12 },
  emptyText: { color: palette.inkMuted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  avatar: { width: 48, height: 48, borderRadius: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: palette.ink, fontSize: 13.5, fontWeight: '900' },
  flag: { fontSize: 15 },
  meta: { color: palette.inkMuted, fontSize: 9.5, marginTop: 3 },
  unblockBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: palette.coralSoft, borderWidth: 1, borderColor: '#F3C5D2' },
  unblockText: { color: palette.coral, fontSize: 10.5, fontWeight: '900' },
});

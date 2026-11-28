import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { palette, shadow } from '../constants/theme';

interface FaqItem {
  id: string;
  category: string;
  icon: keyof typeof Ionicons.glyphMap;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'how-it-works',
    category: 'Getting Started',
    icon: 'flower-outline',
    question: 'How does Bloom work?',
    answer: 'Bloom gives you a private Bloom ID and illustrated avatar so you can meet new adults safely without sharing personal contact details. Tap "Find a match" to enter live random chat, explore people nearby, or swipe Daily Dating Cards to make real connections.',
  },
  {
    id: 'find-connect',
    category: 'Discovery',
    icon: 'compass-outline',
    question: 'How can I find and connect with new people?',
    answer: 'You have four ways to meet people: (1) Live Random Matching from Home, (2) Explore & Search by interests or country, (3) Find People Nearby using location discovery, and (4) Daily Dating Cards which refresh with new suggested profiles every day. Send a Friend Request or direct Mail right from any profile!',
  },
  {
    id: 'audio-video-calls',
    category: 'Calls & Safety',
    icon: 'call-outline',
    question: 'How do audio and video calls work?',
    answer: 'To keep conversations comfortable and respectful, calls do not start immediately. Audio calling unlocks automatically once you have completed 3 minutes of chatting together, and Video calling unlocks after 5 minutes of chatting. You can track the live countdown right in your chat header.',
  },
  {
    id: 'block-report',
    category: 'Calls & Safety',
    icon: 'shield-checkmark-outline',
    question: 'How can I block, unblock, or report someone?',
    answer: 'Open any user’s profile or tap the safety shield inside a chat to Report them under clear categories (Sexual Harassment, Impersonation, Underage User, Fake Profile, Offensive Content, Bullying, Spam/Scam, or Other) or Block them immediately. You can review and Unblock users anytime from the Blocked Users section in the Menu or Settings.',
  },
  {
    id: 'premium',
    category: 'Premium',
    icon: 'diamond-outline',
    question: 'What are the benefits of a Bloom Premium subscription?',
    answer: 'Bloom Premium unlocks full Match History to revisit all previous matches, Exact Location visibility on profiles (where users consent, compared to a 2–3 km approximate radius for free accounts), unlimited Male/Female match filters, Super Likes on Daily Dating Cards, and an ad-free experience.',
  },
  {
    id: 'coins-gifting',
    category: 'Coins & Creators',
    icon: 'wallet-outline',
    question: 'How do Coins, vouchers, and gifting work?',
    answer: 'Coins carry real monetary value (1 Coin = ₹1) and are separate from free chat points. You can buy Coin packages, create or redeem Bloom Vouchers, and send Coins 1:1 to any member or verified Creator directly from their profile or your Wallet. Every transfer updates balances and transaction counts transparently in your transaction history, and approved Creators can withdraw earned Coins.',
  },
  {
    id: 'mailboxes',
    category: 'Messaging',
    icon: 'mail-outline',
    question: 'What is the difference between General Mail and Creator Mailbox?',
    answer: 'Every profile has a "Mail Person" button next to Add Friend for general personal messages stored in your General Mailbox. Verified Creators also have a dedicated Creator Mailbox kept strictly separate from general mail so fan and collaboration messages stay organized.',
  },
  {
    id: 'screenshots',
    category: 'Privacy',
    icon: 'eye-off-outline',
    question: 'Are screenshots blocked in chats and shared images?',
    answer: 'Yes. Bloom enables system-level screenshot protection across chats, One View messages, and images in the Dating/Likes section to keep private conversations and photos protected.',
  },
];

export default function FaqScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const filtered = FAQ_ITEMS.filter((item) =>
    `${item.question} ${item.answer} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>HELP CENTER</Text>
          <Text style={styles.title}>FAQs</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#2E0B1A', '#6C1936', '#942447']} style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="help-buoy" size={26} color="#FFFFFF" />
          </View>
          <Text style={styles.heroTitle}>Frequently Asked Questions</Text>
          <Text style={styles.heroSub}>Quick answers about matching, calls, safety, Coins, mailboxes, and Bloom Premium.</Text>
        </LinearGradient>

        <View style={styles.search}>
          <Ionicons name="search" size={18} color={palette.inkMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search FAQs (calls, coins, premium, block...)"
            placeholderTextColor={palette.inkMuted}
            style={styles.searchInput}
          />
        </View>

        <View style={styles.list}>
          {filtered.map((item) => {
            const expanded = openId === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => setOpenId(expanded ? null : item.id)}
                activeOpacity={0.85}
                style={[styles.card, expanded && styles.cardExpanded]}
              >
                <View style={styles.cardTop}>
                  <View style={[styles.iconBox, expanded && styles.iconBoxActive]}>
                    <Ionicons name={item.icon} size={18} color={expanded ? '#FFFFFF' : palette.coral} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.category}>{item.category.toUpperCase()}</Text>
                    <Text style={styles.question}>{item.question}</Text>
                  </View>
                  <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={palette.inkMuted} />
                </View>
                {expanded && <Text style={styles.answer}>{item.answer}</Text>}
              </TouchableOpacity>
            );
          })}

          {filtered.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No matching questions</Text>
              <Text style={styles.emptySub}>Try searching with simpler keywords like "calls", "coins", or "block".</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, marginBottom: 10 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 26, fontWeight: '900', letterSpacing: -0.6 },
  content: { paddingHorizontal: 18, paddingBottom: 32 },
  hero: { borderRadius: 24, padding: 20, ...shadow.card },
  heroIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: '#FFFFFF', fontSize: 21, fontWeight: '900', marginTop: 12 },
  heroSub: { color: 'rgba(255,255,255,0.78)', fontSize: 11, lineHeight: 16, marginTop: 5 },
  search: { marginTop: 14, height: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  searchInput: { flex: 1, color: palette.ink, fontSize: 12 },
  list: { marginTop: 14, gap: 10 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 14, borderWidth: 1, borderColor: palette.line },
  cardExpanded: { borderColor: palette.coral },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconBox: { width: 38, height: 38, borderRadius: 13, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  iconBoxActive: { backgroundColor: palette.coral },
  category: { color: palette.coral, fontSize: 8, fontWeight: '900', letterSpacing: 0.9 },
  question: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 2, lineHeight: 18 },
  answer: { color: palette.inkSoft, fontSize: 11.5, lineHeight: 18, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: palette.line },
  empty: { alignItems: 'center', paddingVertical: 32 },
  emptyTitle: { color: palette.ink, fontSize: 15, fontWeight: '900' },
  emptySub: { color: palette.inkMuted, fontSize: 11, marginTop: 4, textAlign: 'center' },
});

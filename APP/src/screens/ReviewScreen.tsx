import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { palette, shadow } from '../constants/theme';
import * as api from '../lib/api';
import type { ReviewItem } from '../types/chat';

const CATEGORIES = ['App Experience', 'Calls & Audio', 'Matching', 'Safety', 'Coins', 'Other'];

export default function ReviewScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await api.getMyReviews();
      setReviews(res.reviews);
    } catch {
      /* non-blocking */
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load);

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await api.submitReview(rating, category, comment.trim());
      setReviews((prev) => [res.review, ...prev]);
      setComment('');
      Alert.alert('Thank you for your review!', 'Your feedback helps make Bloom better for everyone.');
    } catch (error) {
      Alert.alert('Could not submit review', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>YOUR FEEDBACK</Text>
          <Text style={styles.title}>Review Bloom</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 36 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient colors={['#2E0B1A', '#6C1936', '#942447']} style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="star" size={26} color="#F9D58B" />
          </View>
          <Text style={styles.heroTitle}>How are you enjoying Bloom?</Text>
          <Text style={styles.heroSub}>Rate your experience and let us know what we can improve next.</Text>
        </LinearGradient>

        <View style={styles.card}>
          <Text style={styles.label}>YOUR RATING</Text>
          <View style={styles.starRow}>
            {[1, 2, 3, 4, 5].map((star) => (
              <TouchableOpacity
                key={star}
                accessibilityLabel={`Rate ${star} stars`}
                onPress={() => setRating(star)}
                style={styles.starBtn}
              >
                <Ionicons name={star <= rating ? 'star' : 'star-outline'} size={34} color={star <= rating ? palette.gold : palette.inkMuted} />
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.ratingHint}>
            {rating === 5 ? 'Loving it!' : rating === 4 ? 'Great experience' : rating === 3 ? 'Good, can improve' : rating === 2 ? 'Needs work' : 'Not happy yet'}
          </Text>

          <Text style={styles.label}>TOPIC</Text>
          <View style={styles.chips}>
            {CATEGORIES.map((item) => {
              const active = category === item;
              return (
                <TouchableOpacity key={item} onPress={() => setCategory(item)} style={[styles.chip, active && styles.chipActive]}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{item}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.label}>WRITE YOUR REVIEW (OPTIONAL)</Text>
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Share what you like or what we should improve..."
            placeholderTextColor={palette.inkMuted}
            multiline
            maxLength={1000}
            style={styles.input}
          />

          <TouchableOpacity
            disabled={submitting}
            onPress={() => { void handleSubmit(); }}
            activeOpacity={0.85}
            style={[styles.submitBtn, submitting && { opacity: 0.5 }]}
          >
            <Ionicons name="send" size={17} color="#FFFFFF" />
            <Text style={styles.submitText}>{submitting ? 'Submitting…' : 'Submit Review'}</Text>
          </TouchableOpacity>
        </View>

        {reviews.length > 0 && (
          <View style={styles.historyWrap}>
            <Text style={styles.sectionTitle}>Your Previous Reviews</Text>
            {reviews.map((item) => (
              <View key={item.id} style={styles.reviewCard}>
                <View style={styles.reviewTop}>
                  <View style={styles.miniStars}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Ionicons key={s} name={s <= item.rating ? 'star' : 'star-outline'} size={13} color={palette.gold} />
                    ))}
                  </View>
                  <Text style={styles.reviewCat}>{item.category}</Text>
                  <Text style={styles.reviewDate}>{new Date(item.createdAt).toLocaleDateString()}</Text>
                </View>
                {item.comment ? <Text style={styles.reviewComment}>{item.comment}</Text> : null}
              </View>
            ))}
          </View>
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
  content: { paddingHorizontal: 18, paddingTop: 14, gap: 14 },
  hero: { borderRadius: 24, padding: 18, ...shadow.card },
  heroIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900', marginTop: 10 },
  heroSub: { color: 'rgba(255,255,255,0.78)', fontSize: 11, lineHeight: 16, marginTop: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: palette.line, padding: 16 },
  label: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 12, marginBottom: 8 },
  starRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 6 },
  starBtn: { padding: 4 },
  ratingHint: { textAlign: 'center', color: palette.coral, fontSize: 11.5, fontWeight: '900', marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line },
  chipActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  chipText: { color: palette.inkSoft, fontSize: 10.5, fontWeight: '800' },
  chipTextActive: { color: '#FFFFFF' },
  input: { minHeight: 92, borderRadius: 16, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line, padding: 12, color: palette.ink, fontSize: 12, textAlignVertical: 'top' },
  submitBtn: { height: 50, borderRadius: 25, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14 },
  submitText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  historyWrap: { gap: 9 },
  sectionTitle: { color: palette.ink, fontSize: 15, fontWeight: '900' },
  reviewCard: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: palette.line, padding: 13 },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniStars: { flexDirection: 'row', gap: 2 },
  reviewCat: { color: palette.coral, fontSize: 9.5, fontWeight: '900', flex: 1 },
  reviewDate: { color: palette.inkMuted, fontSize: 9 },
  reviewComment: { color: palette.inkSoft, fontSize: 11.5, lineHeight: 16.5, marginTop: 7 },
});

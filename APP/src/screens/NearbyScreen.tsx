import { useLiveRefresh } from '../lib/useLiveRefresh';
import { useCreatorMode } from '../components/ThemedPrimitives';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import { palette, shadow } from '../constants/theme';
import { COUNTRY_OPTIONS, detectCurrentLocation, flagForCountry } from '../lib/location';
import * as api from '../lib/api';
import type { Partner, SessionUser } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  user: SessionUser;
  premium: boolean;
  approvedFriendIds: string[];
  outgoingRequests: string[];
  onBack: () => void;
  onUserUpdate: (user: SessionUser) => void;
  onAddFriend: (partner: Partner) => void | Promise<void>;
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock: (partner: Partner) => void | Promise<void>;
  onUpgradePremium: () => void;
  onCoinsSent?: () => void;
}

const RADIUS_OPTIONS = [
  { label: '5 km', value: 5 },
  { label: '25 km', value: 25 },
  { label: '100 km', value: 100 },
  { label: 'Worldwide', value: 0 },
];

export default function NearbyScreen({
  user,
  premium,
  approvedFriendIds,
  outgoingRequests,
  onBack,
  onUserUpdate,
  onAddFriend,
  onOpenChat,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  const [radiusKm, setRadiusKm] = useState<number>(0);
  const [gender, setGender] = useState<'All' | 'Woman' | 'Man'>('All');
  const [people, setPeople] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selected, setSelected] = useState<Partner | null>(null);

  const loadNearby = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getNearbyPeople(radiusKm || undefined, gender);
      setPeople(res.people);
    } catch (error) {
      if (!silent) Alert.alert('Nearby discovery unavailable', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [radiusKm, gender]);
  useLiveRefresh(() => loadNearby(true));

  useEffect(() => { void loadNearby(); }, [loadNearby]);

  const handleDetectGps = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const loc = await detectCurrentLocation();
      const updated = await api.updateLocation({
        latitude: loc.latitude,
        longitude: loc.longitude,
        city: loc.city,
        area: loc.area,
        country: loc.country,
        countryCode: loc.countryCode,
      });
      onUserUpdate(updated);
      await loadNearby();
      Alert.alert('Location updated', `Showing people near ${loc.city}, ${loc.country} ${loc.flag}`);
    } catch (error) {
      Alert.alert('GPS unavailable', error instanceof Error ? error.message : 'You can choose your city manually instead.');
      setPickerOpen(true);
    } finally {
      setLocating(false);
    }
  };

  const handleManualLocation = async (option: (typeof COUNTRY_OPTIONS)[number]) => {
    setPickerOpen(false);
    setLocating(true);
    try {
      const updated = await api.updateLocation({
        latitude: option.lat,
        longitude: option.lng,
        city: option.defaultCity,
        area: 'Central',
        country: option.name,
        countryCode: option.code,
        originCountry: option.name,
        originCountryCode: option.code,
      });
      onUserUpdate(updated);
      await loadNearby();
    } catch (error) {
      Alert.alert('Could not save location', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLocating(false);
    }
  };

  const hasLocation = typeof user.latitude === 'number' && typeof user.longitude === 'number';
  const myFlag = user.flag && user.flag !== '🌍' ? user.flag : flagForCountry(user.country, user.countryCode);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>LOCATION DISCOVERY</Text>
          <Text style={styles.title}>Find People Nearby</Text>
        </View>
        <TouchableOpacity onPress={() => setPickerOpen(true)} style={styles.cityChip}>
          <Text style={styles.cityFlag}>{myFlag}</Text>
          <Ionicons name="chevron-down" size={14} color={palette.ink} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#290B17', '#6C1936', '#8E1838']} style={styles.locCard}>
          <View style={styles.locTop}>
            <View style={styles.locIcon}>
              <Ionicons name="navigate" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.locTitle}>
                {hasLocation ? `${myFlag} ${user.locationLabel || `${user.area ? `${user.area}, ` : ''}${user.city}, ${user.country}`}` : 'Set your location to find people nearby'}
              </Text>
              <Text style={styles.locSub}>
                {premium
                  ? 'Bloom Premium active · Viewing exact distances & areas (where consented).'
                  : 'Find people around you.'}
              </Text>
            </View>
          </View>
          <View style={styles.locActions}>
            <TouchableOpacity disabled={locating} onPress={() => { void handleDetectGps(); }} style={styles.gpsBtn}>
              <Ionicons name="locate" size={15} color={palette.coral} />
              <Text style={styles.gpsBtnText}>{locating ? 'Locating…' : 'Use GPS Location'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPickerOpen(true)} style={styles.manualBtn}>
              <Ionicons name="globe-outline" size={15} color="#FFFFFF" />
              <Text style={styles.manualBtnText}>Pick City</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>

        {!premium && (
          <TouchableOpacity onPress={onUpgradePremium} style={styles.proStrip} activeOpacity={0.85}>
            <Ionicons name="diamond" size={16} color={palette.gold} />
            <Text style={styles.proStripText}>Upgrade to Bloom Premium to unlock exact profile locations & distances.</Text>
            <Ionicons name="chevron-forward" size={16} color={palette.gold} />
          </TouchableOpacity>
        )}

        <View style={styles.filterRow}>
          {RADIUS_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.label}
              onPress={() => setRadiusKm(opt.value)}
              style={[styles.pill, radiusKm === opt.value && styles.pillActive]}
            >
              <Text style={[styles.pillText, radiusKm === opt.value && styles.pillTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.genderRow}>
          {([
            { key: 'All', label: 'Everyone' },
            { key: 'Woman', label: 'Women' },
            { key: 'Man', label: 'Men' },
          ] as const).map((item) => (
            <TouchableOpacity
              key={item.key}
              onPress={() => setGender(item.key)}
              style={[styles.genderChip, gender === item.key && styles.genderChipActive]}
            >
              <Text style={[styles.genderText, gender === item.key && styles.genderTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.listHead}>
          <Text style={styles.listTitle}>People near you</Text>
          <Text style={styles.listCount}>{people.length} found</Text>
        </View>

        {loading ? (
          <View style={styles.emptyBox}>
            <Ionicons name="radio-outline" size={28} color={palette.coral} />
            <Text style={styles.emptyTitle}>Scanning nearby members…</Text>
          </View>
        ) : people.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="location-outline" size={28} color={palette.coral} />
            <Text style={styles.emptyTitle}>
              {radiusKm > 0 ? `No one within ${radiusKm} km` : 'No members found yet'}
            </Text>
            <Text style={styles.emptySub}>
              {radiusKm > 0
                ? 'Try widening the radius to 100 km or Worldwide to meet more members.'
                : 'Real members in your area will appear here as they join Bloom.'}
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {people.map((person) => {
              const originFlag = person.originFlag || person.flag || flagForCountry(person.originCountry || person.country, person.originCountryCode || person.countryCode);
              return (
                <TouchableOpacity key={person.id} onPress={() => setSelected(person)} style={styles.card} activeOpacity={0.85}>
                  <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.cardImg} />
                  <LinearGradient colors={['transparent', 'rgba(24,8,16,0.92)']} style={styles.cardOverlay} />
                  <View style={styles.distBadge}>
                    <Ionicons name="location" size={10} color="#54E3B6" />
                    <Text style={styles.distText} numberOfLines={1}>{person.distanceLabel || `${person.city}`}</Text>
                  </View>
                  {creatorMode && person.isCreator && (
                    <View style={styles.creatorTag}>
                      <Ionicons name="sparkles" size={10} color="#FFF" />
                    </View>
                  )}
                  <View style={styles.cardInfo}>
                    <View style={styles.nameRow}>
                      <Text style={styles.cardName} numberOfLines={1}>{person.name}, {person.age}</Text>
                      {person.verified && <Ionicons name="checkmark-circle" size={13} color="#73DDBB" />}
                    </View>
                    <Text style={styles.cardOrigin} numberOfLines={1}>
                      {originFlag} {person.originCountry || person.country} · {person.city}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Modal visible={pickerOpen} transparent animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.modalShade}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setPickerOpen(false)} />
          <View style={[styles.pickerSheet, { paddingBottom: insets.bottom + 18 }]}>
            <View style={styles.handle} />
            <Text style={styles.pickerTitle}>Choose Your City & Origin</Text>
            <Text style={styles.pickerSub}>Select your region to discover nearby members and display your country flag.</Text>
            <ScrollView style={{ maxHeight: 380, marginTop: 12 }} showsVerticalScrollIndicator={false}>
              {COUNTRY_OPTIONS.map((opt) => (
                <TouchableOpacity key={opt.code} onPress={() => { void handleManualLocation(opt); }} style={styles.countryRow}>
                  <Text style={styles.countryFlag}>{opt.flag}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.countryName}>{opt.defaultCity}, {opt.name}</Text>
                    <Text style={styles.countryCode}>Origin: {opt.name} ({opt.code})</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={palette.inkMuted} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <UserProfileModal
        partner={selected}
        visible={selected !== null}
        premium={premium}
        isFriend={selected ? approvedFriendIds.includes(selected.id) : false}
        friendPending={selected ? outgoingRequests.includes(selected.id) : false}
        onClose={() => setSelected(null)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={async (person) => {
          await onBlock(person);
          setPeople((current) => current.filter((item) => item.id !== person.id));
        }}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, marginBottom: 10 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 24, fontWeight: '900', letterSpacing: -0.6 },
  cityChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 38, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  cityFlag: { fontSize: 18 },
  content: { paddingHorizontal: 18, paddingBottom: 32 },
  locCard: { borderRadius: 24, padding: 17, ...shadow.card },
  locTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  locIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  locTitle: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '900' },
  locSub: { color: 'rgba(255,255,255,0.74)', fontSize: 10, lineHeight: 14, marginTop: 3 },
  locActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  gpsBtn: { flex: 1.3, height: 42, borderRadius: 21, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  gpsBtnText: { color: palette.coral, fontSize: 11, fontWeight: '900' },
  manualBtn: { flex: 1, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.18)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  manualBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  proStrip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: palette.goldSoft, paddingHorizontal: 13, paddingVertical: 11, borderRadius: 16, marginTop: 12 },
  proStripText: { flex: 1, color: '#8F6A21', fontSize: 10, fontWeight: '800', lineHeight: 14 },
  filterRow: { flexDirection: 'row', gap: 7, marginTop: 14 },
  pill: { flex: 1, paddingVertical: 9, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center' },
  pillActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  pillText: { color: palette.inkSoft, fontSize: 10, fontWeight: '800' },
  pillTextActive: { color: '#FFFFFF', fontWeight: '900' },
  genderRow: { flexDirection: 'row', gap: 8, marginTop: 9 },
  genderChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  genderChipActive: { backgroundColor: palette.ink, borderColor: palette.ink },
  genderText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800' },
  genderTextActive: { color: '#FFFFFF' },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 10 },
  listTitle: { color: palette.ink, fontSize: 16, fontWeight: '900' },
  listCount: { color: palette.coral, fontSize: 11, fontWeight: '900' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { width: '48.4%', height: 228, borderRadius: 21, overflow: 'hidden', backgroundColor: palette.surfaceAlt, ...shadow.card },
  cardImg: { width: '100%', height: '100%' },
  cardOverlay: { position: 'absolute', left: 0, right: 0, top: '34%', bottom: 0 },
  distBadge: { position: 'absolute', top: 9, left: 9, right: 42, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(20,10,20,0.68)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, alignSelf: 'flex-start' },
  distText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '800' },
  creatorTag: { position: 'absolute', top: 9, right: 9, width: 26, height: 26, borderRadius: 13, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  cardInfo: { position: 'absolute', left: 10, right: 10, bottom: 11 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardName: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  cardOrigin: { color: 'rgba(255,255,255,0.78)', fontSize: 8.5, marginTop: 3 },
  emptyBox: { alignItems: 'center', paddingVertical: 42, paddingHorizontal: 24, backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: palette.line },
  emptyTitle: { color: palette.ink, fontSize: 15, fontWeight: '900', marginTop: 10 },
  emptySub: { color: palette.inkMuted, fontSize: 10.5, textAlign: 'center', lineHeight: 16, marginTop: 5 },
  modalShade: { flex: 1, backgroundColor: 'rgba(20,8,16,0.58)' },
  pickerSheet: { backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 14 },
  pickerTitle: { color: palette.ink, fontSize: 19, fontWeight: '900' },
  pickerSub: { color: palette.inkMuted, fontSize: 10.5, marginTop: 3 },
  countryRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: palette.line },
  countryFlag: { fontSize: 24 },
  countryName: { color: palette.ink, fontSize: 12.5, fontWeight: '900' },
  countryCode: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
});

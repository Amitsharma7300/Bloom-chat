import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import ProfileCompletion from '../components/ProfileCompletion';
import React, { useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, shadow } from '../constants/theme';
import PersonAvatar from '../components/PersonAvatar';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { COUNTRY_OPTIONS, detectCurrentLocation, flagForCountry } from '../lib/location';
import { avatarsForGender } from '../lib/avatars';
import { useKeyboard } from '../lib/useKeyboard';
import * as api from '../lib/api';
import type { SessionUser } from '../types/chat';

interface Props {
  user: SessionUser;
  unreadGeneralMail?: number;
  unreadCreatorMail?: number;
  onBack: () => void;
  onSettings: () => void;
  onFindMatch: () => void;
  onUserUpdate: (user: SessionUser) => void;
  onOpenMailbox: () => void;
  onOpenCreatorMailbox: () => void;
  onOpenWallet: () => void;
  onOpenCreator: () => void;
  onOpenBlocked: () => void;
  onOpenFaq: () => void;
}

const INTEREST_PRESETS = ['Music', 'Travel', 'Movies', 'Coffee', 'Tech', 'Fitness', 'Books', 'Gaming', 'Cricket', 'Food', 'Art', 'Anime'];

export default function ProfileScreen({
  user,
  unreadGeneralMail = 0,
  unreadCreatorMail = 0,
  onBack,
  onSettings,
  onFindMatch,
  onUserUpdate,
  onOpenMailbox,
  onOpenCreatorMailbox,
  onOpenWallet,
  onOpenCreator,
  onOpenBlocked,
  onOpenFaq,
}: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const [editOpen, setEditOpen] = useState(false);
  const [age, setAge] = useState(user.ageConfirmed ? String(user.age) : '');
  const [confirmAge, setConfirmAge] = useState(Boolean(user.ageConfirmed));
  const [pictureOpen, setPictureOpen] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pictureError, setPictureError] = useState('');
  const [customInterest, setCustomInterest] = useState('');
  const [name, setName] = useState(user.name);
  const [about, setAbout] = useState(user.about);
  const [language, setLanguage] = useState(user.language);
  const [city, setCity] = useState(user.city === 'Private' ? '' : user.city);
  const [originCountry, setOriginCountry] = useState(user.originCountry || (user.country === 'Private' ? 'India' : user.country));
  const [originCode, setOriginCode] = useState(user.originCountryCode || user.countryCode || 'IN');
  const [interests, setInterests] = useState<string[]>(user.interests);
  const [locationConsent, setLocationConsent] = useState<boolean>(user.locationConsent ?? true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const originFlag = user.originFlag || user.flag || flagForCountry(user.originCountry || user.country, user.originCountryCode || user.countryCode);
  const displayOrigin = user.originCountry || user.country || 'Private';
  const displayLocation = user.locationLabel && user.locationLabel !== 'Private' ? user.locationLabel : user.city && user.city !== 'Private' ? `${user.area ? `${user.area}, ` : ''}${user.city}, ${user.country}` : 'Not set yet';

  const openEditor = () => {
    setAge(user.ageConfirmed ? String(user.age) : '');
    setConfirmAge(Boolean(user.ageConfirmed));
    setName(user.name);
    setAbout(user.about);
    setLanguage(user.language);
    setCity(user.city === 'Private' ? '' : user.city);
    setOriginCountry(user.originCountry || (user.country === 'Private' ? 'India' : user.country));
    setOriginCode(user.originCountryCode || user.countryCode || 'IN');
    setInterests(user.interests);
    setLocationConsent(user.locationConsent ?? true);
    setEditOpen(true);
  };

  const toggleInterest = (tag: string) => {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length < 8 ? [...prev, tag] : prev
    );
  };

  const handleSave = async () => {
    if (name.trim().length < 2) {
      Alert.alert('Invalid name', 'Name must be at least 2 characters.');
      return;
    }
    if (age && (!/^\d{2,3}$/.test(age) || Number(age) < 18 || Number(age) > 120 || !confirmAge)) {
      Alert.alert('Confirm your age', 'Enter your actual age between 18 and 120 and confirm it.');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateProfile({
        name: name.trim(),
        ...(age && confirmAge ? { age: Number(age), ageConfirmed: true as const } : {}),
        about: about.trim(),
        language: language.trim() || 'English',
        city: city.trim() || 'Private',
        country: originCountry,
        countryCode: originCode,
        originCountry,
        originCountryCode: originCode,
        interests,
        locationConsent,
      });
      onUserUpdate(updated);
      setEditOpen(false);
    } catch (error) {
      Alert.alert('Could not save profile', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshGps = async () => {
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
        originCountry: loc.country,
        originCountryCode: loc.countryCode,
        locationConsent,
      });
      onUserUpdate(updated);
      setCity(loc.city);
      setOriginCountry(loc.country);
      setOriginCode(loc.countryCode);
      Alert.alert('Location updated', `${loc.flag} ${loc.city}, ${loc.country}`);
    } catch (error) {
      Alert.alert('GPS unavailable', error instanceof Error ? error.message : 'You can pick your country below.');
    } finally {
      setLocating(false);
    }
  };

  const choosePhoto = async () => {
    setPictureError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      if (asset.fileSize && asset.fileSize > 10_000_000) throw new Error('Choose an image smaller than 10 MB.');
      if (asset.mimeType && !['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(asset.mimeType)) throw new Error('Choose a supported photo.');
      const converted = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width: 640 } }], { format: ImageManipulator.SaveFormat.JPEG, compress: 0.8, base64: true });
      if (!converted.base64 || converted.base64.length > 2_666_668) throw new Error('Photo is too large. Choose a smaller image.');
      setPicture(`data:image/jpeg;base64,${converted.base64}`);
    } catch (error) { setPictureError(error instanceof Error ? error.message : 'Could not open photo'); }
  };
  const savePicture = async () => {
    if (!picture || uploading) return;
    setUploading(true); setProgress(0); setPictureError('');
    try { onUserUpdate(await api.updatePicture(picture, setProgress)); setPictureOpen(false); setPicture(null); }
    catch (error) { setPictureError(error instanceof Error ? error.message : 'Upload failed'); }
    finally { setUploading(false); }
  };

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.headerButton}>
            <Ionicons name="arrow-back" size={21} color={palette.ink} />
          </TouchableOpacity>
          <View style={styles.headerTitle}>
            <Text style={styles.eyebrow}>YOUR BLOOM SPACE</Text>
            <Text style={styles.title}>My profile</Text>
          </View>
          <TouchableOpacity accessibilityLabel="Edit profile" onPress={openEditor} style={styles.headerButton}>
            <Ionicons name="create-outline" size={20} color={palette.coral} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Settings" onPress={onSettings} style={styles.headerButton}>
            <Ionicons name="settings-outline" size={21} color={palette.ink} />
          </TouchableOpacity>
        </View>

        <LinearGradient colors={['#2B0C19', '#641A3A', '#9A2852']} style={styles.hero}>
          <View style={styles.glow} />
          <View style={styles.heroTopRow}>
            <View style={styles.heroPill}>
              <View style={styles.liveDot} />
              <Text style={styles.heroPillText}>{user.appMode === 'creator' && user.isCreator ? 'Verified Creator' : 'Ready to meet someone'}</Text>
            </View>
            <View style={styles.originPill}>
              <Text style={{ fontSize: 15 }}>{originFlag}</Text>
              <Text style={styles.originPillText}>{displayOrigin}</Text>
            </View>
          </View>
          <View style={styles.avatarWrap}>
            <PersonAvatar avatar={user.avatar} gender={user.gender} style={styles.avatar} />
            <TouchableOpacity accessibilityLabel="Edit profile picture" onPress={() => { setPicture(null); setPictureError(''); setPictureOpen(true); }} style={{ position: 'absolute', right: -2, bottom: -2, backgroundColor: palette.surface, borderRadius: 18, padding: 8 }}>
              <Ionicons name="pencil" size={16} color={palette.coral} />
            </TouchableOpacity>
          </View>
          <Text style={styles.name}>{user.name}</Text>
          <Text style={styles.avatarLabel}>{user.gender} / {user.ageConfirmed ? `${user.age} years` : 'Age not confirmed'}</Text>
          <Text style={styles.locationLine}>
            <Ionicons name="location" size={12} color="#F8C6D7" /> {displayLocation}
          </Text>
          {typeof user.latitude === 'number' && typeof user.longitude === 'number' && <Text style={styles.locationLine}>{user.latitude.toFixed(5)}, {user.longitude.toFixed(5)}</Text>}
          <Text style={styles.bio}>{user.about || 'Your next good conversation is one tap away.'}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Find a random chat" onPress={onFindMatch} style={styles.matchButton} activeOpacity={0.85}>
            <Ionicons name="shuffle" size={21} color={palette.coral} />
            <Text style={styles.matchButtonText}>Find a random chat</Text>
            <Ionicons name="arrow-forward" size={19} color={palette.coral} />
          </TouchableOpacity>
        </LinearGradient>

        <ProfileCompletion user={user} onComplete={openEditor} />
        <View style={styles.stats}>
          <TouchableOpacity onPress={onOpenWallet} style={styles.stat}>
            <View style={[styles.statIcon, { backgroundColor: palette.goldSoft }]}>
              <Ionicons name="wallet-outline" size={18} color={palette.gold} />
            </View>
            <Text style={styles.statValue}>{user.coins ?? 0} 🪙</Text>
            <Text style={styles.statLabel}>₹{user.coins ?? 0} Coins</Text>
          </TouchableOpacity>
          <View style={styles.statDivider} />
          <View style={styles.stat}>
            <View style={styles.statIcon}>
              <Ionicons name="flower-outline" size={18} color={palette.coral} />
            </View>
            <Text style={styles.statValue}>{user.points}</Text>
            <Text style={styles.statLabel}>Points</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.stat}>
            <View style={styles.statIcon}>
              <Text style={{ fontSize: 17 }}>{originFlag}</Text>
            </View>
            <Text style={styles.statValue} numberOfLines={1}>{displayOrigin}</Text>
            <Text style={styles.statLabel}>Origin</Text>
          </View>
        </View>

        {/* Mailboxes Section: Separate General Mailbox + Creator Mailbox */}
        <Text style={styles.sectionTitle}>Mailboxes</Text>
        <View style={styles.mailRow}>
          <TouchableOpacity onPress={onOpenMailbox} style={styles.mailCard} activeOpacity={0.84}>
            <View style={[styles.mailIcon, { backgroundColor: palette.coralSoft }]}>
              <Ionicons name="mail" size={20} color={palette.coral} />
            </View>
            <Text style={styles.mailTitle}>General Mailbox</Text>
            <Text style={styles.mailSub}>Personal member mails</Text>
            {unreadGeneralMail > 0 && (
              <View style={styles.mailBadge}>
                <Text style={styles.mailBadgeText}>{unreadGeneralMail} new</Text>
              </View>
            )}
          </TouchableOpacity>

          {user.appMode === 'creator' && <TouchableOpacity onPress={onOpenCreatorMailbox} style={[styles.mailCard, styles.creatorMailCard]} activeOpacity={0.84}>
            <View style={[styles.mailIcon, { backgroundColor: palette.violetSoft }]}>
              <Ionicons name="sparkles" size={20} color={palette.violet} />
            </View>
            <Text style={styles.mailTitle}>Creator Mailbox</Text>
            <Text style={styles.mailSub}>Separate creator inbox</Text>
            {unreadCreatorMail > 0 && (
              <View style={[styles.mailBadge, { backgroundColor: palette.violet }]}>
                <Text style={styles.mailBadgeText}>{unreadCreatorMail} new</Text>
              </View>
            )}
          </TouchableOpacity>}
        </View>

        {/* Quick Links */}
        <Text style={styles.sectionTitle}>Wallet, Safety & Help</Text>
        <View style={styles.menuCard}>
          <ProfileRow icon="wallet-outline" title="Coins, Vouchers & Trade" sub={`Balance: ${user.coins ?? 0} Coins (₹${user.coins ?? 0})`} onPress={onOpenWallet} />
          {user.appMode === 'creator' && <ProfileRow icon="sparkles-outline" title="Creator Hub & Withdrawals" sub={user.isCreator ? 'Approved Creator account' : 'Apply to verify & earn Coins'} onPress={onOpenCreator} />}
          <ProfileRow icon="ban-outline" title="Blocked Users" sub="View & unblock blocked accounts" onPress={onOpenBlocked} />
          <ProfileRow icon="help-circle-outline" title="FAQs & Help Center" sub="Calls, safety, Premium & Coins guide" onPress={onOpenFaq} last />
        </View>

        {user.interests.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Your interests</Text>
            <View style={styles.interests}>
              {user.interests.map((item) => (
                <View key={item} style={styles.interest}>
                  <Text style={styles.interestText}>{item}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <View style={styles.idCard}>
          <View style={styles.idIcon}>
            <Ionicons name="finger-print-outline" size={23} color={palette.violet} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.idLabel}>Your private Bloom ID</Text>
            <Text selectable style={styles.idValue}>{user.bloomId}</Text>
          </View>
          <Ionicons name="lock-closed" size={17} color={palette.inkMuted} />
        </View>
        <Text style={styles.privacy}>Your portrait is an illustration. No photo is required to meet people on Bloom.</Text>
      </ScrollView>

      <Modal visible={pictureOpen} transparent animationType="slide" onRequestClose={() => { if (!uploading) setPictureOpen(false); }}>
        <View style={[styles.modalShade, { justifyContent: 'center', padding: 20, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }]}>
          <ScrollView style={{ maxHeight: '100%', maxWidth: 420, width: '100%', alignSelf: 'center', backgroundColor: palette.canvas, borderRadius: 24 }} contentContainerStyle={{ padding: 20, gap: 14 }} showsVerticalScrollIndicator={false}>
            <Text style={styles.editTitle}>Profile picture</Text>
            <Text style={{ color: palette.inkSoft }}>Change Avatar</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
              {avatarsForGender(user.gender).map((avatar, index) => <TouchableOpacity disabled={uploading} key={avatar} accessibilityRole="button" accessibilityLabel={`Select avatar ${index + 1}`} accessibilityState={{ selected: picture === avatar || (!picture && user.avatar === avatar) }} onPress={() => setPicture(avatar)} style={{ width: '28%', maxWidth: 84, aspectRatio: 1, padding: 3, borderWidth: 2, borderColor: (picture === avatar || (!picture && user.avatar === avatar)) ? palette.coral : palette.line, borderRadius: 48 }}><PersonAvatar avatar={avatar} gender={user.gender} style={{ width: '100%', height: '100%', borderRadius: 44 }} /></TouchableOpacity>)}
            </View>
            <TouchableOpacity disabled={uploading} onPress={() => { void choosePhoto(); }}><Text style={{ color: palette.coral, fontWeight: '800' }}>Upload Your Own DP</Text></TouchableOpacity>
            {picture && <PersonAvatar avatar={picture} gender={user.gender} style={{ width: 100, height: 100, borderRadius: 50, alignSelf: 'center' }} />}
            {uploading && <><Text style={{ color: palette.inkSoft }}>{progress < 100 ? `Uploading ${progress}%` : 'Saving picture...'}</Text><View style={{ height: 6, backgroundColor: palette.surfaceAlt }}><View style={{ width: `${progress}%`, height: 6, backgroundColor: palette.coral }} /></View></>}
            {!!pictureError && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{pictureError}</Text>}
            <TouchableOpacity disabled={!picture || uploading} onPress={() => { void savePicture(); }} style={[styles.saveBtn, (!picture || uploading) && { opacity: 0.5 }]}><Text style={styles.saveBtnText}>{uploading ? 'Saving...' : 'Save picture'}</Text></TouchableOpacity>
            <TouchableOpacity disabled={uploading} onPress={() => setPictureOpen(false)}><Text style={{ color: palette.inkSoft, textAlign: 'center' }}>Cancel</Text></TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
      {/* Edit Profile & Origin Modal */}
      <Modal visible={editOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <KeyboardSafeView style={styles.modalShade}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setEditOpen(false)} />
          <View style={[styles.editSheet, { paddingBottom: keyboard.visible ? 12 : insets.bottom + 18 }]}>
            <View style={styles.handle} />
            <View style={styles.editHead}>
              <Text style={styles.editTitle}>Edit Profile & Origin</Text>
              <TouchableOpacity onPress={() => setEditOpen(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={19} color={palette.ink} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
              <TouchableOpacity onPress={() => { setEditOpen(false); setPicture(null); setPictureError(''); setPictureOpen(true); }} style={{ paddingVertical: 12 }}>
                <Text style={{ color: palette.coral, fontWeight: '800' }}>Choose profile picture</Text>
              </TouchableOpacity>
              <Text style={styles.fieldLabel}>DISPLAY NAME</Text>
              <TextInput value={name} onChangeText={setName} maxLength={24} style={styles.fieldInput} />

              <Text style={styles.fieldLabel}>ACTUAL AGE</Text>
              <TextInput accessibilityLabel="Actual age" value={age} onChangeText={value => { setAge(value.replace(/[^0-9]/g, '')); setConfirmAge(false); }} placeholder="18" placeholderTextColor={palette.inkMuted} keyboardType="number-pad" maxLength={3} style={styles.fieldInput} />
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: confirmAge }} onPress={() => { if (age) setConfirmAge(!confirmAge); }} style={styles.consentRow}>
                <Ionicons name={confirmAge ? 'checkbox' : 'square-outline'} size={22} color={palette.coral} />
                <Text style={{ color: palette.inkSoft, flex: 1 }}>I confirm this is my actual age (18 or older).</Text>
              </TouchableOpacity>
              <Text style={styles.fieldLabel}>ABOUT YOU</Text>
              <TextInput value={about} onChangeText={setAbout} maxLength={280} multiline style={[styles.fieldInput, { minHeight: 72, textAlignVertical: 'top', paddingTop: 10 }]} />

              <Text style={styles.fieldLabel}>LANGUAGE</Text>
              <TextInput value={language} onChangeText={setLanguage} maxLength={40} style={styles.fieldInput} />

              <Text style={styles.fieldLabel}>CITY & GPS LOCATION</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput value={city} onChangeText={setCity} placeholder="City" placeholderTextColor={palette.inkMuted} style={[styles.fieldInput, { flex: 1 }]} />
                <TouchableOpacity disabled={locating} onPress={() => { void handleRefreshGps(); }} style={styles.gpsSmallBtn}>
                  <Ionicons name="locate" size={16} color="#FFFFFF" />
                  <Text style={styles.gpsSmallText}>{locating ? '...' : 'GPS'}</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>ORIGIN COUNTRY (SHOWS FLAG ON PROFILE)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.countryStrip}>
                {COUNTRY_OPTIONS.map((opt) => {
                  const active = originCode === opt.code;
                  return (
                    <TouchableOpacity
                      key={opt.code}
                      onPress={() => {
                        setOriginCountry(opt.name);
                        setOriginCode(opt.code);

                      }}
                      style={[styles.countryPill, active && styles.countryPillActive]}
                    >
                      <Text style={{ fontSize: 16 }}>{opt.flag}</Text>
                      <Text style={[styles.countryPillText, active && { color: '#FFFFFF' }]}>{opt.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TouchableOpacity onPress={() => setLocationConsent(!locationConsent)} style={styles.consentRow}>
                <View style={[styles.checkbox, locationConsent && styles.checkboxActive]}>
                  {locationConsent && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.consentTitle}>Allow exact location for Premium members</Text>
                  <Text style={styles.consentSub}>Manage who can view your location details.</Text>
                </View>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>INTERESTS ({interests.length}/8)</Text>
              <View style={styles.interests}>
                {Array.from(new Set([...INTEREST_PRESETS, ...interests])).map((tag) => {
                  const active = interests.includes(tag);
                  return (
                    <TouchableOpacity key={tag} onPress={() => toggleInterest(tag)} style={[styles.interest, active && styles.interestActive]}>
                      <Text style={[styles.interestText, active && { color: '#FFFFFF' }]}>{tag}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <TextInput accessibilityLabel="Add interest" value={customInterest} onChangeText={setCustomInterest} maxLength={30} placeholder="Your interest" style={[styles.fieldInput, { flex: 1 }]} />
                <TouchableOpacity disabled={!customInterest.trim() || interests.length >= 8} onPress={() => { const tag = customInterest.trim(); if (tag && !interests.some(item => item.toLowerCase() === tag.toLowerCase())) setInterests([...interests, tag]); setCustomInterest(''); }} style={styles.gpsSmallBtn}><Text style={styles.gpsSmallText}>Add</Text></TouchableOpacity>
              </View>
            </ScrollView>

            <TouchableOpacity disabled={saving} onPress={() => { void handleSave(); }} style={[styles.saveBtn, saving && { opacity: 0.5 }]}>
              <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save Changes'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardSafeView>
      </Modal>
    </>
  );
}

function ProfileRow({ icon, title, sub, onPress, last = false }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; onPress: () => void; last?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} style={[styles.menuRow, last && { borderBottomWidth: 0 }]}>
      <View style={styles.menuRowIcon}>
        <Ionicons name={icon} size={19} color={palette.coral} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.menuRowTitle}>{title}</Text>
        <Text style={styles.menuRowSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={17} color={palette.inkMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  content: { paddingHorizontal: 18, paddingBottom: 35 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 17 },
  headerButton: { width: 41, height: 41, borderRadius: 21, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1 },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.7 },
  hero: { borderRadius: 30, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 21, alignItems: 'center', overflow: 'hidden', ...shadow.card },
  glow: { position: 'absolute', width: 240, height: 240, borderRadius: 120, borderWidth: 34, borderColor: 'rgba(255,255,255,0.055)', right: -75, top: -90 },
  heroTopRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroPill: { flexDirection: 'row', gap: 7, alignItems: 'center', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.13)' },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#54E3B6' },
  heroPillText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  originPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  originPillText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  avatarWrap: { marginTop: 18, borderRadius: 53, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', ...shadow.coral },
  avatar: { width: 98, height: 98, borderRadius: 49 },
  name: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 12, letterSpacing: -0.5 },
  avatarLabel: { color: '#F8C6D7', fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  locationLine: { color: 'rgba(255,255,255,0.82)', fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  bio: { color: 'rgba(255,255,255,0.74)', fontSize: 11.5, lineHeight: 16, textAlign: 'center', marginTop: 10, maxWidth: 270 },
  matchButton: { width: '100%', height: 50, borderRadius: 25, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 15, marginTop: 18 },
  matchButtonText: { color: palette.coral, fontSize: 13, fontWeight: '900', flex: 1, textAlign: 'center' },
  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 22, paddingVertical: 15, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: palette.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  statValue: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 6 },
  statLabel: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
  statDivider: { width: 1, height: 48, backgroundColor: palette.line },
  sectionTitle: { color: palette.ink, fontSize: 16, fontWeight: '900', marginTop: 22, marginBottom: 10 },
  mailRow: { flexDirection: 'row', gap: 10 },
  mailCard: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 14, borderWidth: 1, borderColor: palette.line },
  creatorMailCard: { borderColor: '#DFC5D2' },
  mailIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  mailTitle: { color: palette.ink, fontSize: 12.5, fontWeight: '900', marginTop: 10 },
  mailSub: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  mailBadge: { alignSelf: 'flex-start', marginTop: 8, backgroundColor: palette.coral, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  mailBadgeText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900' },
  menuCard: { backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: palette.line, overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: palette.line },
  menuRowIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  menuRowTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  menuRowSub: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  interests: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  interest: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: palette.violetSoft },
  interestActive: { backgroundColor: palette.coral },
  interestText: { color: palette.violet, fontSize: 10, fontWeight: '800' },
  idCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 20, padding: 15, marginTop: 22 },
  idIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: palette.violetSoft, alignItems: 'center', justifyContent: 'center' },
  idLabel: { color: palette.inkMuted, fontSize: 9, fontWeight: '800' },
  idValue: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 3 },
  privacy: { color: palette.inkMuted, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 15, paddingHorizontal: 22 },
  modalShade: { flex: 1, backgroundColor: 'rgba(20,8,16,0.58)' },
  editSheet: { maxHeight: '88%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 12 },
  editHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  editTitle: { color: palette.ink, fontSize: 19, fontWeight: '900' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  fieldLabel: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 12, marginBottom: 6 },
  fieldInput: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: palette.line, minHeight: 44, paddingHorizontal: 12, color: palette.ink, fontSize: 12 },
  gpsSmallBtn: { height: 44, paddingHorizontal: 14, borderRadius: 14, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', gap: 5 },
  gpsSmallText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  countryStrip: { gap: 8, paddingVertical: 4 },
  countryPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  countryPillActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  countryPillText: { color: palette.ink, fontSize: 10.5, fontWeight: '800' },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 15, backgroundColor: palette.surfaceAlt, marginTop: 12 },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: palette.inkMuted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  checkboxActive: { backgroundColor: palette.mint, borderColor: palette.mint },
  consentTitle: { color: palette.ink, fontSize: 11, fontWeight: '900' },
  consentSub: { color: palette.inkMuted, fontSize: 9, lineHeight: 13, marginTop: 2 },
  saveBtn: { height: 50, borderRadius: 25, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  saveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
});

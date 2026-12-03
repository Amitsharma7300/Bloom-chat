import React, { useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, shadow } from '../constants/theme';
import PersonAvatar from '../components/PersonAvatar';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { AVATAR_CHOICES, GENDER_AVATARS, isCustomPhotoAvatar } from '../lib/avatars';
import { COUNTRY_OPTIONS, detectCurrentLocation, flagForCountry } from '../lib/location';
import { useKeyboard } from '../lib/useKeyboard';
import * as api from '../lib/api';
import type { SessionUser } from '../types/chat';

interface Props {
  user: SessionUser;
  ageConfirmed?: boolean;
  unreadGeneralMail?: number;
  unreadCreatorMail?: number;
  onBack: () => void;
  onSettings: () => void;
  onFindMatch: () => void;
  onUserUpdate: (user: SessionUser) => void;
  onAgeConfirmed?: () => void;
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
  ageConfirmed = false,
  unreadGeneralMail = 0,
  unreadCreatorMail = 0,
  onBack,
  onSettings,
  onFindMatch,
  onUserUpdate,
  onAgeConfirmed,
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
  const [dpModalOpen, setDpModalOpen] = useState(false);
  const [name, setName] = useState(user.name);
  const [ageText, setAgeText] = useState(String(user.age || 18));
  const [about, setAbout] = useState(user.about);
  const [language, setLanguage] = useState(user.language);
  const [city, setCity] = useState(user.city === 'Private' ? '' : user.city);
  const [originCountry, setOriginCountry] = useState(user.originCountry || (user.country === 'Private' ? 'India' : user.country));
  const [originCode, setOriginCode] = useState(user.originCountryCode || user.countryCode || 'IN');
  const [interests, setInterests] = useState<string[]>(user.interests);
  const [customInterest, setCustomInterest] = useState('');
  const [locationConsent, setLocationConsent] = useState<boolean>(user.locationConsent ?? true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const originFlag = user.originFlag || user.flag || flagForCountry(user.originCountry || user.country, user.originCountryCode || user.countryCode);
  const displayOrigin = user.originCountry || user.country || 'Private';
  const displayLocation = user.city && user.city !== 'Private' ? `${user.area ? `${user.area}, ` : ''}${user.city}, ${user.country}` : 'Not set yet';
  const hasCustomDp = isCustomPhotoAvatar(user.avatar);
  const effectiveAgeConfirmed = Boolean(ageConfirmed || user.ageConfirmed);

  const completion = useMemo(() => {
    const checks = [
      { key: 'identity', label: 'Name & Gender', weight: 15, done: Boolean(user.name?.trim().length >= 2), action: 'edit' as const },
      { key: 'dp', label: 'Add DP / Avatar', weight: 20, done: hasCustomDp || (Boolean(user.avatar) && user.avatar !== GENDER_AVATARS[user.gender]), action: 'dp' as const },
      { key: 'age', label: 'Confirm Age', weight: 20, done: effectiveAgeConfirmed, action: 'edit' as const },
      { key: 'about', label: 'Add Bio', weight: 15, done: Boolean(user.about && user.about.trim().length >= 5), action: 'edit' as const },
      { key: 'interests', label: 'Pick 2+ Interests', weight: 15, done: user.interests.length >= 2, action: 'edit' as const },
      { key: 'location', label: 'Set City', weight: 15, done: Boolean(user.city && user.city !== 'Private'), action: 'edit' as const },
    ];
    const percent = checks.reduce((sum, item) => sum + (item.done ? item.weight : 0), 0);
    return { percent, checks, missing: checks.filter((item) => !item.done) };
  }, [effectiveAgeConfirmed, hasCustomDp, user.about, user.avatar, user.city, user.gender, user.interests.length, user.name]);

  const openEditor = () => {
    setName(user.name);
    setAgeText(String(user.age || 18));
    setAbout(user.about);
    setLanguage(user.language);
    setCity(user.city === 'Private' ? '' : user.city);
    setOriginCountry(user.originCountry || (user.country === 'Private' ? 'India' : user.country));
    setOriginCode(user.originCountryCode || user.countryCode || 'IN');
    setInterests(user.interests);
    setCustomInterest('');
    setLocationConsent(user.locationConsent ?? true);
    setEditOpen(true);
  };

  const toggleInterest = (tag: string) => {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length < 8 ? [...prev, tag] : prev
    );
  };

  const addCustomInterestTag = () => {
    const clean = customInterest.trim();
    if (!clean) return;
    if (interests.length >= 8) {
      Alert.alert('Limit reached', 'You can pick up to 8 interests.');
      return;
    }
    if (!interests.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      setInterests((prev) => [...prev, clean.slice(0, 24)]);
    }
    setCustomInterest('');
  };

  const applyAvatar = async (avatarUri: string) => {
    setSaving(true);
    try {
      const updated = await api.updateProfile({ avatar: avatarUri });
      onUserUpdate(updated);
      setDpModalOpen(false);
    } catch (error) {
      Alert.alert('Could not update photo', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const pickOwnDp = async (source: 'camera' | 'library') => {
    try {
      const perm = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission required', source === 'camera' ? 'Allow camera access to take a DP.' : 'Allow photo access to upload your own DP.');
        return;
      }
      const picked = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.75 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.75 });
      if (picked.canceled || !picked.assets[0]?.uri) return;
      const converted = await ImageManipulator.manipulateAsync(
        picked.assets[0].uri,
        [{ resize: { width: 512 } }],
        { format: ImageManipulator.SaveFormat.JPEG, compress: 0.72, base64: true }
      );
      if (!converted.base64) throw new Error('Photo processing failed.');
      await applyAvatar(`data:image/jpeg;base64,${converted.base64}`);
    } catch (error) {
      Alert.alert('DP upload failed', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const handleSave = async () => {
    if (name.trim().length < 2) {
      Alert.alert('Invalid name', 'Name must be at least 2 characters.');
      return;
    }
    const parsedAge = Math.floor(Number(ageText));
    if (!Number.isFinite(parsedAge) || parsedAge < 18 || parsedAge > 99) {
      Alert.alert('Invalid age', 'Please enter a valid age between 18 and 99.');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateProfile({
        name: name.trim(),
        age: parsedAge,
        ageConfirmed: true,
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
      onAgeConfirmed?.();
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
              <Text style={styles.heroPillText}>{user.isCreator ? 'Verified Creator' : 'Ready to meet someone'}</Text>
            </View>
            <View style={styles.originPill}>
              <Text style={{ fontSize: 15 }}>{originFlag}</Text>
              <Text style={styles.originPillText}>{displayOrigin}</Text>
            </View>
          </View>

          {/* Avatar circle with side Edit button for Change to Avatar / Put your own DP */}
          <View style={styles.avatarContainer}>
            <TouchableOpacity activeOpacity={0.9} onPress={() => setDpModalOpen(true)} style={styles.avatarWrap}>
              <PersonAvatar avatar={user.avatar} gender={user.gender} style={styles.avatar} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Change to avatar or put your own DP"
              onPress={() => setDpModalOpen(true)}
              activeOpacity={0.85}
              style={styles.avatarEditBadge}
            >
              <Ionicons name="pencil" size={15} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <Text style={styles.name}>{user.name}, {user.age || 18}</Text>
          <TouchableOpacity onPress={() => setDpModalOpen(true)} activeOpacity={0.8}>
            <Text style={styles.avatarLabel}>
              {hasCustomDp ? 'Custom DP' : 'Illustrated avatar'} · {user.gender} · Tap to change DP / Avatar
            </Text>
          </TouchableOpacity>
          <Text style={styles.locationLine}>
            <Ionicons name="location" size={12} color="#F8C6D7" /> {displayLocation}
          </Text>
          <Text style={styles.bio}>{user.about || 'Your next good conversation is one tap away.'}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Find a random chat" onPress={onFindMatch} style={styles.matchButton} activeOpacity={0.85}>
            <Ionicons name="shuffle" size={21} color={palette.coral} />
            <Text style={styles.matchButtonText}>Find a random chat</Text>
            <Ionicons name="arrow-forward" size={19} color={palette.coral} />
          </TouchableOpacity>
        </LinearGradient>

        {/* Profile Setup & Completion Percentage Card */}
        <View style={styles.completionCard}>
          <View style={styles.completionHead}>
            <View>
              <Text style={styles.completionTitle}>Profile Setup</Text>
              <Text style={styles.completionSub}>
                {completion.percent === 100
                  ? 'Your Bloom profile is 100% complete!'
                  : `${completion.missing.length} step${completion.missing.length > 1 ? 's' : ''} left to complete your profile`}
              </Text>
            </View>
            <View style={[styles.percentPill, completion.percent === 100 && styles.percentPillDone]}>
              <Text style={[styles.percentText, completion.percent === 100 && { color: palette.mint }]}>{completion.percent}%</Text>
            </View>
          </View>
          <View style={styles.progressTrack}>
            <LinearGradient
              colors={completion.percent === 100 ? ['#2F9F7D', '#1F7A5E'] : ['#F06482', '#8E1838']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.progressFill, { width: `${completion.percent}%` }]}
            />
          </View>
          {completion.missing.length > 0 && (
            <View style={styles.missingRow}>
              {completion.missing.map((step) => (
                <TouchableOpacity
                  key={step.key}
                  onPress={() => (step.action === 'dp' ? setDpModalOpen(true) : openEditor())}
                  style={styles.missingChip}
                >
                  <Ionicons name="add-circle-outline" size={13} color={palette.coral} />
                  <Text style={styles.missingChipText}>{step.label} (+{step.weight}%)</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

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
          <TouchableOpacity onPress={openEditor} style={styles.stat}>
            <View style={styles.statIcon}>
              <Ionicons name="calendar-outline" size={18} color={effectiveAgeConfirmed ? palette.mint : palette.coral} />
            </View>
            <Text style={styles.statValue}>{user.age || 18} yrs</Text>
            <Text style={[styles.statLabel, !effectiveAgeConfirmed && { color: palette.coral, fontWeight: '900' }]}>
              {effectiveAgeConfirmed ? 'Age verified' : 'Update age'}
            </Text>
          </TouchableOpacity>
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

          <TouchableOpacity onPress={onOpenCreatorMailbox} style={[styles.mailCard, styles.creatorMailCard]} activeOpacity={0.84}>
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
          </TouchableOpacity>
        </View>

        {/* Quick Links */}
        <Text style={styles.sectionTitle}>Wallet, Safety & Help</Text>
        <View style={styles.menuCard}>
          <ProfileRow icon="wallet-outline" title="Coins, Vouchers & Trade" sub={`Balance: ${user.coins ?? 0} Coins (₹${user.coins ?? 0})`} onPress={onOpenWallet} />
          <ProfileRow icon="sparkles-outline" title="Creator Hub & Withdrawals" sub={user.isCreator ? 'Approved Creator account' : 'Apply to verify & earn Coins'} onPress={onOpenCreator} />
          <ProfileRow icon="ban-outline" title="Blocked Users" sub="View & unblock blocked accounts" onPress={onOpenBlocked} />
          <ProfileRow icon="help-circle-outline" title="FAQs & Help Center" sub="Calls, safety, Premium & Coins guide" onPress={onOpenFaq} last />
        </View>

        <View style={styles.rowBetweenHeader}>
          <Text style={[styles.sectionTitle, { marginTop: 0, marginBottom: 0 }]}>Your interests</Text>
          <TouchableOpacity onPress={openEditor}>
            <Text style={styles.editInlineLink}>Edit Interests</Text>
          </TouchableOpacity>
        </View>
        {user.interests.length > 0 ? (
          <View style={styles.interests}>
            {user.interests.map((item) => (
              <View key={item} style={styles.interest}>
                <Text style={styles.interestText}>{item}</Text>
              </View>
            ))}
          </View>
        ) : (
          <TouchableOpacity onPress={openEditor} style={styles.emptyInterestBox}>
            <Ionicons name="sparkles-outline" size={16} color={palette.coral} />
            <Text style={styles.emptyInterestText}>Tap to add interests so Bloom finds better matches</Text>
          </TouchableOpacity>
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
        <Text style={styles.privacy}>Use an illustrated Bloom avatar or upload your own DP anytime.</Text>
      </ScrollView>

      {/* Change to Avatar & Put Your Own DP Modal */}
      <Modal visible={dpModalOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setDpModalOpen(false)}>
        <View style={styles.modalShade}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setDpModalOpen(false)} />
          <View style={[styles.editSheet, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.handle} />
            <View style={styles.editHead}>
              <Text style={styles.editTitle}>Profile Photo & Avatar</Text>
              <TouchableOpacity onPress={() => setDpModalOpen(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={19} color={palette.ink} />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>PUT YOUR OWN DP</Text>
            <View style={styles.dpActionsRow}>
              <TouchableOpacity disabled={saving} onPress={() => { void pickOwnDp('library'); }} style={styles.dpActionCard}>
                <View style={[styles.dpActionIcon, { backgroundColor: palette.coralSoft }]}>
                  <Ionicons name="images" size={22} color={palette.coral} />
                </View>
                <Text style={styles.dpActionTitle}>Put your own DP</Text>
                <Text style={styles.dpActionSub}>Upload photo from gallery</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={saving} onPress={() => { void pickOwnDp('camera'); }} style={styles.dpActionCard}>
                <View style={[styles.dpActionIcon, { backgroundColor: palette.violetSoft }]}>
                  <Ionicons name="camera" size={22} color={palette.violet} />
                </View>
                <Text style={styles.dpActionTitle}>Take Selfie DP</Text>
                <Text style={styles.dpActionSub}>Capture with camera</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.fieldLabel, { marginTop: 18 }]}>OR CHANGE TO AVATAR</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.avatarPickerRow}>
              {AVATAR_CHOICES.map((choice) => {
                const selected = user.avatar === choice.uri;
                return (
                  <TouchableOpacity
                    key={choice.uri}
                    disabled={saving}
                    onPress={() => { void applyAvatar(choice.uri); }}
                    style={[styles.avatarChoiceCard, selected && styles.avatarChoiceSelected]}
                  >
                    <PersonAvatar avatar={choice.uri} gender={choice.gender} style={styles.avatarChoiceImg} />
                    <Text style={[styles.avatarChoiceLabel, selected && { color: palette.coral, fontWeight: '900' }]}>{choice.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Edit Profile, Age, Interests & Origin Modal */}
      <Modal visible={editOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <KeyboardSafeView style={styles.modalShade}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setEditOpen(false)} />
          <View style={[styles.editSheet, { paddingBottom: keyboard.visible ? 12 : insets.bottom + 18 }]}>
            <View style={styles.handle} />
            <View style={styles.editHead}>
              <Text style={styles.editTitle}>Edit Profile, Age & Interests</Text>
              <TouchableOpacity onPress={() => setEditOpen(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={19} color={palette.ink} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
              <Text style={styles.fieldLabel}>DISPLAY NAME</Text>
              <TextInput value={name} onChangeText={setName} maxLength={24} style={styles.fieldInput} />

              <Text style={styles.fieldLabel}>YOUR AGE (18–99) {!effectiveAgeConfirmed ? '· REQUIRED' : ''}</Text>
              <View style={styles.ageRow}>
                <TouchableOpacity
                  onPress={() => {
                    const n = Math.max(18, (Math.floor(Number(ageText)) || 18) - 1);
                    setAgeText(String(n));
                  }}
                  style={styles.ageStepBtn}
                >
                  <Ionicons name="remove" size={18} color={palette.ink} />
                </TouchableOpacity>
                <TextInput
                  value={ageText}
                  onChangeText={(t) => setAgeText(t.replace(/[^0-9]/g, '').slice(0, 2))}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={[styles.fieldInput, { flex: 1, textAlign: 'center', fontWeight: '900', fontSize: 16 }]}
                />
                <TouchableOpacity
                  onPress={() => {
                    const n = Math.min(99, (Math.floor(Number(ageText)) || 18) + 1);
                    setAgeText(String(n));
                  }}
                  style={styles.ageStepBtn}
                >
                  <Ionicons name="add" size={18} color={palette.ink} />
                </TouchableOpacity>
              </View>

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
                        if (!city) setCity(opt.defaultCity);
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
                  <Text style={styles.consentSub}>Free users always see only an approximate 2–3 km radius.</Text>
                </View>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>INTERESTS ({interests.length}/8)</Text>
              <View style={styles.interests}>
                {[...new Set([...INTEREST_PRESETS, ...interests])].map((tag) => {
                  const active = interests.includes(tag);
                  return (
                    <TouchableOpacity key={tag} onPress={() => toggleInterest(tag)} style={[styles.interest, active && styles.interestActive]}>
                      <Text style={[styles.interestText, active && { color: '#FFFFFF' }]}>{tag}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <TextInput
                  value={customInterest}
                  onChangeText={setCustomInterest}
                  placeholder="Add custom interest..."
                  placeholderTextColor={palette.inkMuted}
                  style={[styles.fieldInput, { flex: 1 }]}
                  onSubmitEditing={addCustomInterestTag}
                />
                <TouchableOpacity onPress={addCustomInterestTag} style={styles.gpsSmallBtn}>
                  <Ionicons name="add" size={17} color="#FFFFFF" />
                  <Text style={styles.gpsSmallText}>Add</Text>
                </TouchableOpacity>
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
  avatarContainer: { marginTop: 18, position: 'relative' },
  avatarWrap: { borderRadius: 53, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', ...shadow.coral },
  avatar: { width: 98, height: 98, borderRadius: 49 },
  avatarEditBadge: { position: 'absolute', right: -2, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: palette.coral, borderWidth: 2.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  name: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 12, letterSpacing: -0.5 },
  avatarLabel: { color: '#F8C6D7', fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  locationLine: { color: 'rgba(255,255,255,0.82)', fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  bio: { color: 'rgba(255,255,255,0.74)', fontSize: 11.5, lineHeight: 16, textAlign: 'center', marginTop: 10, maxWidth: 270 },
  matchButton: { width: '100%', height: 50, borderRadius: 25, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 15, marginTop: 18 },
  matchButtonText: { color: palette.coral, fontSize: 13, fontWeight: '900', flex: 1, textAlign: 'center' },
  completionCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 22, padding: 15, marginTop: 16 },
  completionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  completionTitle: { color: palette.ink, fontSize: 14, fontWeight: '900' },
  completionSub: { color: palette.inkMuted, fontSize: 10, marginTop: 2 },
  percentPill: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 12, backgroundColor: palette.coralSoft },
  percentPillDone: { backgroundColor: palette.mintSoft },
  percentText: { color: palette.coral, fontSize: 13, fontWeight: '900' },
  progressTrack: { height: 9, borderRadius: 5, backgroundColor: palette.surfaceAlt, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 5 },
  missingRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 },
  missingChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: palette.coralSoft },
  missingChipText: { color: palette.coral, fontSize: 9.5, fontWeight: '800' },
  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 22, paddingVertical: 15, marginTop: 14 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: palette.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  statValue: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 6 },
  statLabel: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
  statDivider: { width: 1, height: 48, backgroundColor: palette.line },
  sectionTitle: { color: palette.ink, fontSize: 16, fontWeight: '900', marginTop: 22, marginBottom: 10 },
  rowBetweenHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  editInlineLink: { color: palette.coral, fontSize: 11, fontWeight: '900' },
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
  emptyInterestBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 13, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  emptyInterestText: { color: palette.inkSoft, fontSize: 11, fontWeight: '700' },
  idCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 20, padding: 15, marginTop: 22 },
  idIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: palette.violetSoft, alignItems: 'center', justifyContent: 'center' },
  idLabel: { color: palette.inkMuted, fontSize: 9, fontWeight: '800' },
  idValue: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 3 },
  privacy: { color: palette.inkMuted, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 15, paddingHorizontal: 22 },
  modalShade: { flex: 1, backgroundColor: 'rgba(20,8,16,0.58)' },
  editSheet: { maxHeight: '88%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 12 },
  editHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  editTitle: { color: palette.ink, fontSize: 18, fontWeight: '900' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  dpActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  dpActionCard: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: palette.line, padding: 14, alignItems: 'center' },
  dpActionIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  dpActionTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  dpActionSub: { color: palette.inkMuted, fontSize: 9.5, textAlign: 'center', marginTop: 2 },
  avatarPickerRow: { gap: 10, paddingVertical: 6 },
  avatarChoiceCard: { width: 82, alignItems: 'center', padding: 8, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: palette.line },
  avatarChoiceSelected: { borderColor: palette.coral, backgroundColor: palette.coralSoft },
  avatarChoiceImg: { width: 58, height: 58, borderRadius: 29 },
  avatarChoiceLabel: { color: palette.inkSoft, fontSize: 10, fontWeight: '700', marginTop: 6 },
  fieldLabel: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 12, marginBottom: 6 },
  fieldInput: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: palette.line, minHeight: 44, paddingHorizontal: 12, color: palette.ink, fontSize: 12 },
  ageRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ageStepBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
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

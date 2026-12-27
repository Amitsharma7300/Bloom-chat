import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Ionicons } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '../constants/theme';
import * as api from '../lib/api';
import type { SessionUser } from '../types/chat';

export type CreatorSection = 'content_verification' | 'criteria' | 'kyc' | 'paytm_eligibility' | 'restrictions' | 'subscription';
const titles: Record<CreatorSection, string> = { content_verification: 'Content Verification', criteria: 'Criteria', kyc: 'KYC', paytm_eligibility: 'Paytm Eligibility', restrictions: 'Restrictions', subscription: 'Subscription' };
export default function CreatorRequirementsScreen({ section, user, onBack, onVerification, onProfile, onSubscribe }: { section: CreatorSection; user: SessionUser; onBack: () => void; onVerification: () => void; onProfile: () => void; onSubscribe: () => void }) {
  const insets = useSafeAreaInsets();
  const [overview, setOverview] = useState<api.CreatorOverview | null>(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); void api.getCreatorOverview().then(setOverview).catch(err => setError(err instanceof Error ? err.message : 'Could not load creator status')); };
  useEffect(load, []);
  useLiveRefresh(async () => { setOverview(await api.getCreatorOverview()); });
  const age = user.ageConfirmed && user.age >= 18;
  const text = section === 'criteria' ? `Adult age confirmation: ${age ? 'Complete' : 'Required'}\nIdentity review: ${overview?.isCreator ? 'Approved' : overview?.application?.status || 'Not started'}\nMinimum withdrawal: ${overview?.config.minWithdrawalCoins} eligible Coins\nCreator share: ${overview?.config.creatorSharePercent}%`
    : section === 'paytm_eligibility' ? `Identity review: ${overview?.isCreator ? 'Approved' : 'Required'}\nAdult age confirmation: ${age ? 'Complete' : 'Required'}\nEligible earnings: ${overview?.wallet.eligibleCoins ?? 0} Coins\nPaytm payouts are not connected. KYC, tax and payout-account verification must be completed before a provider payout can be enabled.`
    : section === 'restrictions' ? 'Creator mode provides access to application tools. Earnings require creator approval. Applications and withdrawals require confirmed adult age. Withdrawals require sufficient earned Coins, admin approval, KYC and tax checks. Purchased Coins are not eligible earnings. Subscriptions do not grant creator approval.'
    : section === 'subscription' ? `Bloom Premium: ${user.premium ? 'Active' : 'Inactive'}\n${user.premiumUntil ? `Valid until ${new Date(user.premiumUntil).toLocaleDateString()}` : 'No active subscription expiry.'}\nPremium benefits and creator approval are separate. Purchases remain unavailable until verified store billing is connected.`
    : section === 'kyc' ? `Creator identity review: ${overview?.application?.status || 'Not started'}\nThe existing verification flow collects live photos for review. Financial KYC, tax and payout-account checks require a connected provider; identity review alone does not complete financial KYC.`
    : `Verification status: ${overview?.application?.status || 'Not started'}\nLive identity verification: ${overview?.verificationAvailable ? 'Available' : 'Provider not configured'}\nExisting content safety rules and report tools remain active. Creator mode does not mark content or identity as verified.`;
  return <ScrollView style={{ flex: 1, backgroundColor: palette.canvas }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, gap: 20 }}>
    <TouchableOpacity accessibilityLabel="Back" onPress={onBack}><Ionicons name="arrow-back" size={24} color={palette.ink} /></TouchableOpacity>
    <Text style={{ fontSize: 26, fontWeight: '800', color: palette.ink }}>{titles[section]}</Text>
    {error ? <><Text style={{ color: palette.danger }}>{error}</Text><TouchableOpacity onPress={load}><Text style={{ color: palette.coral }}>Retry</Text></TouchableOpacity></> : !overview ? <Text style={{ color: palette.inkSoft }}>Loading creator details…</Text> : <View style={{ padding: 20, borderRadius: 20, backgroundColor: palette.surface, gap: 20 }}>
      <Text style={{ color: palette.inkSoft, lineHeight: 24 }}>{text}</Text>
      <TouchableOpacity onPress={section === 'subscription' ? onSubscribe : !age ? onProfile : onVerification} style={{ padding: 14, borderRadius: 14, backgroundColor: palette.coral }}><Text style={{ color: '#FFF', textAlign: 'center', fontWeight: '800' }}>{section === 'subscription' ? 'View subscription options' : !age ? 'Confirm age in profile' : 'Open creator verification'}</Text></TouchableOpacity>
    </View>}
  </ScrollView>;
}

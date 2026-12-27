import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import KeyboardSafeView from '../components/KeyboardSafeView';
import MailTerms from '../components/MailTerms';
import { mailWords, MAIL_WORD_LIMIT } from '../lib/mailPolicy';
import { palette, shadow } from '../constants/theme';
import { useKeyboard } from '../lib/useKeyboard';
import * as api from '../lib/api';
import type { MailItem, MailboxType, Partner } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  initialMailId?: string;
  onInitialMailHandled?: () => void;
  initialMailbox?: MailboxType;
  creatorMode?: boolean;
  premium: boolean;
  approvedFriendIds: string[];
  outgoingRequests: string[];
  onBack: () => void;
  onOpenCreator?: () => void;
  onAddFriend: (partner: Partner) => void | Promise<void>;
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock: (partner: Partner) => void | Promise<void>;
  onUpgradePremium: () => void;
  onCoinsSent?: () => void;
}

export default function MailboxScreen({
  initialMailId,
  onInitialMailHandled,
  initialMailbox = 'general',
  creatorMode = false,
  premium,
  approvedFriendIds,
  outgoingRequests,
  onBack,
  onOpenCreator,
  onAddFriend,
  onOpenChat,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const [mailbox, setMailbox] = useState<MailboxType>(creatorMode ? initialMailbox : 'general');
  const [folder, setFolder] = useState<'inbox' | 'sent'>('inbox');
  const [mails, setMails] = useState<MailItem[]>([]);
  const [unreadGeneral, setUnreadGeneral] = useState(0);
  const [unreadCreator, setUnreadCreator] = useState(0);
  const [isCreator, setIsCreator] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeMail, setActiveMail] = useState<MailItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [profilePartner, setProfilePartner] = useState<Partner | null>(null);
  const replySubject = activeMail?.subject ? `Re: ${activeMail.subject.replace(/^Re:\s*/i, '')}`.slice(0, 120) : 'Reply';

  useEffect(() => { setMailbox(creatorMode ? initialMailbox : 'general'); if (!creatorMode) { setActiveMail(null); setReplyText(''); } }, [initialMailbox, creatorMode]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getMails(mailbox, folder);
      setMails(res.mails);
      setUnreadGeneral(res.unreadGeneral);
      setUnreadCreator(res.unreadCreator);
      setIsCreator(res.isCreator);
    } catch (error) {
      if (!silent) Alert.alert('Could not load mailbox', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [mailbox, folder]);
  useLiveRefresh(async () => {
    await load(true);
    if (activeMail) {
      try { const { mail } = await api.getMail(activeMail.id); setActiveMail(current => current?.id === mail.id ? mail : current); }
      catch (error) { if (error instanceof api.ApiError && [403, 404].includes(error.status)) setActiveMail(null); }
    }
  });

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!initialMailId) return;
    let active = true;
    setFolder('inbox');
    void api.getMail(initialMailId).then(({ mail }) => {
      if (!active) return;
      setMailbox(mail.mailboxType);
      setActiveMail(mail);
      setReplyText('');
      if (!mail.readAt) void api.markMailRead(mail.id).then(() => { if (active) void load(); }).catch(() => {});
      onInitialMailHandled?.();
    }).catch(error => {
      if (!active) return;
      Alert.alert('Mail unavailable', error instanceof Error ? error.message : 'This mail may have been deleted.');
      onInitialMailHandled?.();
    });
    return () => { active = false; };
  }, [initialMailId]);

  const openMail = (mail: MailItem) => {
    setActiveMail(mail);
    setReplyText('');
    if (folder === 'inbox' && !mail.readAt) {
      void api.markMailRead(mail.id).then(({ readAt }) => {
        setMails((prev) => prev.map((item) => item.id === mail.id ? { ...item, readAt } : item));
        if (mailbox === 'creator') setUnreadCreator((n) => Math.max(0, n - 1));
        else setUnreadGeneral((n) => Math.max(0, n - 1));
      }).catch(() => {});
    }
  };

  const handleReply = async () => {
    if (!activeMail || !replyText.trim() || sendingReply) return;
    const target = folder === 'inbox' ? activeMail.sender : activeMail.recipient;
    const replyMailboxType: MailboxType = activeMail.mailboxType === 'creator' && target.isCreator ? 'creator' : 'general';
    setSendingReply(true);
    try {
      const sent = await api.sendMail(
        target.id,
        replyText.trim(),
        replySubject,
        replyMailboxType
      );
      if (!sent) return;
      onCoinsSent?.();
      Alert.alert('Reply sent', `Your reply was sent to ${target.name}.`);
      setReplyText('');
      setActiveMail(null);
      void load();
    } catch (error) {
      Alert.alert('Reply failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDelete = (mailId: string) => {
    Alert.alert('Delete this mail?', 'This message will be permanently removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void api.deleteMail(mailId).then(() => {
            setMails((prev) => prev.filter((item) => item.id !== mailId));
            setActiveMail(null);
          }).catch((error) => Alert.alert('Could not delete', String(error)));
        },
      },
    ]);
  };

  const creatorView = creatorMode && mailbox === 'creator';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.eyebrow, creatorView && { color: palette.violet }]}>
            {creatorView ? 'SEPARATE CREATOR INBOX' : 'PERSONAL MESSAGING'}
          </Text>
          <Text style={styles.title}>{creatorView ? 'Creator Mailbox' : 'Mailbox'}</Text>
        </View>
        <TouchableOpacity onPress={() => { void load(); }} style={styles.backBtn}>
          <Ionicons name="refresh" size={18} color={palette.ink} />
        </TouchableOpacity>
      </View>

      {/* Distinct Mailbox Switcher: General vs Separate Creator Mailbox */}
      <View style={styles.mailboxSwitch}>
        <TouchableOpacity
          onPress={() => setMailbox('general')}
          style={[styles.switchBtn, !creatorView && styles.switchGeneralActive]}
        >
          <Ionicons name="mail" size={16} color={!creatorView ? '#FFFFFF' : palette.coral} />
          <Text style={[styles.switchText, !creatorView && styles.switchTextActive]}>General Mail</Text>
          {unreadGeneral > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{unreadGeneral}</Text></View>}
        </TouchableOpacity>

        {creatorMode && <TouchableOpacity
          onPress={() => setMailbox('creator')}
          style={[styles.switchBtn, creatorView && styles.switchCreatorActive]}
        >
          <Ionicons name="sparkles" size={16} color={creatorView ? '#FFFFFF' : palette.violet} />
          <Text style={[styles.switchText, creatorView && styles.switchTextActive]}>Creator Mailbox</Text>
          {unreadCreator > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{unreadCreator}</Text></View>}
        </TouchableOpacity>}
      </View>

      {creatorView && (
        <LinearGradient colors={['#2C1025', '#6D2943', '#8E1838']} style={styles.creatorBanner}>
          <Ionicons name="sparkles" size={20} color="#F9D58B" />
          <View style={{ flex: 1 }}>
            <Text style={styles.creatorBannerTitle}>
              {isCreator ? 'Verified Creator Mailbox Active' : 'Dedicated Creator Mailbox'}
            </Text>
            <Text style={styles.creatorBannerSub}>
              {isCreator
                ? 'Messages sent to your Creator profile arrive here, strictly separate from your General Mail.'
                : 'Mail sent to Creator profiles appears in Sent. Become a verified Creator to receive Creator Mails.'}
            </Text>
          </View>
          {!isCreator && onOpenCreator && (
            <TouchableOpacity onPress={onOpenCreator} style={styles.applyChip}>
              <Text style={styles.applyChipText}>Apply</Text>
            </TouchableOpacity>
          )}
        </LinearGradient>
      )}

      <View style={styles.folderTabs}>
        {(['inbox', 'sent'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => setFolder(tab)}
            style={[styles.folderTab, folder === tab && styles.folderTabActive]}
          >
            <Ionicons
              name={tab === 'inbox' ? 'mail-open-outline' : 'paper-plane-outline'}
              size={14}
              color={folder === tab ? palette.ink : palette.inkMuted}
            />
            <Text style={[styles.folderText, folder === tab && styles.folderTextActive]}>
              {tab === 'inbox' ? 'Inbox' : 'Sent'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={[styles.list, !mails.length && styles.emptyWrap]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.empty}>
            <Ionicons name="mail-open-outline" size={30} color={creatorView ? palette.violet : palette.coral} />
            <Text style={styles.emptyTitle}>Loading {creatorView ? 'Creator Mailbox' : 'Mailbox'}…</Text>
          </View>
        ) : mails.length === 0 ? (
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, creatorView && { backgroundColor: palette.violetSoft }]}>
              <Ionicons name={creatorView ? 'sparkles-outline' : 'mail-outline'} size={28} color={creatorView ? palette.violet : palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>
              {folder === 'inbox'
                ? creatorView ? 'No Creator Mails yet' : 'Your Mailbox is empty'
                : creatorView ? 'No sent Creator Mails' : 'No sent mails yet'}
            </Text>
            <Text style={styles.emptySub}>
              {creatorView
                ? 'Open any Creator’s profile and tap "Send to Creator Mailbox" to send dedicated creator mail.'
                : 'Open any user profile and tap "Mail Person" next to Add Friend to start a conversation by mail.'}
            </Text>
          </View>
        ) : (
          mails.map((mail) => {
            const peer = folder === 'inbox' ? mail.sender : mail.recipient;
            const unread = folder === 'inbox' && !mail.readAt;
            return (
              <TouchableOpacity
                key={mail.id}
                onPress={() => openMail(mail)}
                activeOpacity={0.85}
                style={[styles.mailCard, unread && styles.mailCardUnread]}
              >
                <PersonAvatar avatar={peer.avatar} gender={peer.gender} style={styles.avatar} />
                <View style={{ flex: 1 }}>
                  <View style={styles.mailTop}>
                    <View style={styles.peerRow}>
                      <Text style={styles.peerName}>{folder === 'sent' ? `To ${peer.name}` : peer.name}</Text>
                      <Text style={styles.peerFlag}>{peer.originFlag || peer.flag}</Text>
                      {unread && <View style={styles.unreadDot} />}
                    </View>
                    <Text style={styles.mailDate}>{new Date(mail.createdAt).toLocaleDateString()}</Text>
                  </View>
                  {mail.subject ? <Text style={styles.mailSubject} numberOfLines={1}>{mail.subject}</Text> : null}
                  <Text style={styles.mailPreview} numberOfLines={2}>{mail.body}</Text>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Mail Reader & Reply Modal */}
      <Modal visible={activeMail !== null} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setActiveMail(null)}>
        {activeMail && (() => {
          const peer = folder === 'inbox' ? activeMail.sender : activeMail.recipient;
          return (
            <KeyboardSafeView style={styles.modalShade}>
              <TouchableOpacity style={{ flex: 1 }} onPress={() => setActiveMail(null)} />
              <View style={[styles.readerSheet, { paddingBottom: keyboard.visible ? 12 : insets.bottom + 18 }]}>
                <View style={styles.handle} />
                <View style={styles.readerHead}>
                  <TouchableOpacity
                    onPress={() => { setActiveMail(null); setProfilePartner(peer); }}
                    style={styles.readerPeer}
                  >
                    <PersonAvatar avatar={peer.avatar} gender={peer.gender} style={styles.readerAvatar} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.readerName}>{peer.name} {peer.originFlag || peer.flag}</Text>
                      <Text style={styles.readerMeta}>
                        {activeMail.mailboxType === 'creator' ? 'Creator Mailbox' : 'General Mailbox'} · {new Date(activeMail.createdAt).toLocaleString()}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDelete(activeMail.id)} style={styles.delBtn}>
                    <Ionicons name="trash-outline" size={18} color={palette.danger} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setActiveMail(null)} style={styles.closeBtn}>
                    <Ionicons name="close" size={19} color={palette.ink} />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.readerBodyWrap} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  {activeMail.subject ? <Text style={styles.readerSubject}>{activeMail.subject}</Text> : null}
                  <Text style={styles.readerBody}>{activeMail.body}</Text>
                </ScrollView>

                {replyText.trim() ? <MailTerms recipientId={peer.id} subject={replySubject} body={replyText} /> : null}
                <View style={styles.replyBox}>
                  <TextInput
                    value={replyText}
                    onChangeText={setReplyText}
                    placeholder={`Reply to ${peer.name}...`}
                    placeholderTextColor={palette.inkMuted}
                    multiline
                    maxLength={20000}
                    style={styles.replyInput}
                  />
                  <TouchableOpacity
                    disabled={!replyText.trim() || sendingReply || mailWords(replySubject, replyText) > MAIL_WORD_LIMIT}
                    onPress={() => { void handleReply(); }}
                    style={[styles.replySend, (!replyText.trim() || sendingReply) && { opacity: 0.45 }]}
                  >
                    <Ionicons name="send" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            </KeyboardSafeView>
          );
        })()}
      </Modal>

      <UserProfileModal
        partner={profilePartner}
        visible={profilePartner !== null}
        premium={premium}
        isFriend={profilePartner ? approvedFriendIds.includes(profilePartner.id) : false}
        friendPending={profilePartner ? outgoingRequests.includes(profilePartner.id) : false}
        onClose={() => setProfilePartner(null)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={onBlock}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
  mailboxSwitch: { flexDirection: 'row', gap: 8, marginHorizontal: 18, marginTop: 14 },
  switchBtn: { flex: 1, height: 44, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  switchGeneralActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  switchCreatorActive: { backgroundColor: palette.violet, borderColor: palette.violet },
  switchText: { color: palette.inkSoft, fontSize: 11, fontWeight: '900' },
  switchTextActive: { color: '#FFFFFF' },
  badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#241018', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },
  creatorBanner: { marginHorizontal: 18, marginTop: 12, borderRadius: 18, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 10, ...shadow.card },
  creatorBannerTitle: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  creatorBannerSub: { color: 'rgba(255,255,255,0.78)', fontSize: 9.5, lineHeight: 14, marginTop: 2 },
  applyChip: { backgroundColor: '#FFFFFF', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 12 },
  applyChipText: { color: palette.coral, fontSize: 10, fontWeight: '900' },
  folderTabs: { flexDirection: 'row', marginHorizontal: 18, marginTop: 12, padding: 4, borderRadius: 17, backgroundColor: palette.surfaceAlt },
  folderTab: { flex: 1, height: 34, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  folderTabActive: { backgroundColor: '#FFFFFF' },
  folderText: { color: palette.inkMuted, fontSize: 10.5, fontWeight: '800' },
  folderTextActive: { color: palette.ink, fontWeight: '900' },
  list: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28, gap: 9 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 28, paddingBottom: 60 },
  emptyIcon: { width: 62, height: 62, borderRadius: 21, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: palette.ink, fontSize: 16.5, fontWeight: '900', marginTop: 12 },
  emptySub: { color: palette.inkMuted, fontSize: 10.5, textAlign: 'center', lineHeight: 16, marginTop: 6 },
  mailCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, padding: 13, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  mailCardUnread: { borderColor: palette.coral, backgroundColor: palette.coralSoft },
  avatar: { width: 46, height: 46, borderRadius: 16 },
  mailTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  peerRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  peerName: { color: palette.ink, fontSize: 13, fontWeight: '900' },
  peerFlag: { fontSize: 14 },
  unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.coral },
  mailDate: { color: palette.inkMuted, fontSize: 9 },
  mailSubject: { color: palette.ink, fontSize: 11.5, fontWeight: '900', marginTop: 4 },
  mailPreview: { color: palette.inkSoft, fontSize: 10.5, lineHeight: 15, marginTop: 3 },
  modalShade: { flex: 1, backgroundColor: 'rgba(18,8,16,0.58)' },
  readerSheet: { maxHeight: '90%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 14 },
  readerHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: palette.line },
  readerPeer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  readerAvatar: { width: 44, height: 44, borderRadius: 15 },
  readerName: { color: palette.ink, fontSize: 14.5, fontWeight: '900' },
  readerMeta: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
  delBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFE9ED', alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  readerBodyWrap: { flexShrink: 1, maxHeight: 260, paddingVertical: 14 },
  readerSubject: { color: palette.ink, fontSize: 16, fontWeight: '900', marginBottom: 8 },
  readerBody: { color: palette.inkSoft, fontSize: 13, lineHeight: 20 },
  replyBox: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: palette.line },
  replyInput: { flex: 1, minHeight: 44, maxHeight: 100, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, paddingHorizontal: 13, paddingVertical: 10, color: palette.ink, fontSize: 12 },
  replySend: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
});

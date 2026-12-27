import { useLiveRefresh } from '../lib/useLiveRefresh';
import { useCreatorMode } from '../components/ThemedPrimitives';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { palette, shadow } from '../constants/theme';
import * as api from '../lib/api';
import type { Partner } from '../types/chat';

interface Props {
  friends: Partner[];
  people: Partner[];
  onBack: () => void;
  onOpenCreator: () => void;
  onBalanceChanged?: () => void;
}

type WalletTab = 'send' | 'buy' | 'vouchers' | 'history';
type HistoryFilter = 'all' | 'sent' | 'received' | 'purchase' | 'voucher';

export default function WalletScreen({ friends, people, onBack, onOpenCreator, onBalanceChanged }: Props) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  const [data, setData] = useState<api.CoinWalletOverview | null>(null);
  const [tab, setTab] = useState<WalletTab>('send');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [busy, setBusy] = useState(false);

  // Send / Trade state
  const [recipientBloomId, setRecipientBloomId] = useState('');
  const [sendAmount, setSendAmount] = useState('10');
  const [sendNote, setSendNote] = useState('');
  const transferReqId = useRef<string | null>(null);

  // Buy Coins state
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'play_store' | 'apple_pay'>('upi');

  // Vouchers state
  const [redeemCode, setRedeemCode] = useState('');
  const [createVoucherCoins, setCreateVoucherCoins] = useState('50');
  const [createVoucherNote, setCreateVoucherNote] = useState('');
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    try {
      setData(await api.getCoinWallet());
    } catch (error) {
      if (!silent) Alert.alert('Wallet unavailable', error instanceof Error ? error.message : 'Please try again.');
    }
  }, []);
  useLiveRefresh(() => load(true));

  useEffect(() => { void load(); }, [load]);

  const runAction = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await load();
      onBalanceChanged?.();
    } catch (error) {
      Alert.alert('Transaction failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const quickContacts = [...friends, ...people].filter((p, idx, all) => Boolean(p.bloomId) && all.findIndex((x) => x.id === p.id) === idx).slice(0, 6);
  const wallet = data?.wallet;
  const rate = data?.config.rupeesPerCoin ?? 1;
  const coinName = data?.config.coinName ?? 'Coins';

  const filteredTx = (data?.transactions ?? []).filter((tx) => {
    if (historyFilter === 'all') return true;
    if (historyFilter === 'sent') return tx.type === 'transfer_sent';
    if (historyFilter === 'received') return tx.type === 'transfer_received';
    if (historyFilter === 'purchase') return tx.type === 'purchase';
    return tx.type.startsWith('voucher_');
  });

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>REAL-VALUE CURRENCY</Text>
          <Text style={styles.title}>Coins, Vouchers & Trade</Text>
        </View>
        {creatorMode && <TouchableOpacity onPress={onOpenCreator} style={styles.creatorChip}>
          <Ionicons name="sparkles" size={14} color={palette.coral} />
          <Text style={styles.creatorChipText}>{creatorMode ? 'Creator' : 'Become a Creator and Earn'}</Text>
        </TouchableOpacity>}
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
        {/* Hero Balance & Monetary Value Card */}
        <LinearGradient colors={['#290B17', '#6C1936', '#962247']} style={styles.hero}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroKicker}>TOTAL BALANCE (1 COIN = ₹{rate})</Text>
              <Text style={styles.heroCoins}>{wallet?.totalCoins ?? 0} {coinName}</Text>
              <Text style={styles.heroValue}>Real Value: ₹{(wallet?.monetaryValueRupees ?? 0).toFixed(2)}</Text>
            </View>
            <View style={styles.heroIcon}>
              <Ionicons name="wallet" size={26} color="#F9D58B" />
            </View>
          </View>

          <View style={styles.statGrid}>
            <View style={styles.statCell}>
              <Text style={styles.statVal}>{wallet?.purchasedCoins ?? 0}</Text>
              <Text style={styles.statLbl}>Purchased</Text>
            </View>
            {creatorMode && <>
            <View style={styles.statDiv} />
            <View style={styles.statCell}>
              <Text style={styles.statVal}>{wallet?.earnedCoins ?? 0}</Text>
              <Text style={styles.statLbl}>Earned</Text>
            </View>
            </>}
            <View style={styles.statDiv} />
            <View style={styles.statCell}>
              <Text style={styles.statVal}>{wallet?.sentCount ?? 0}</Text>
              <Text style={styles.statLbl}>Sent (#)</Text>
            </View>
            <View style={styles.statDiv} />
            <View style={styles.statCell}>
              <Text style={styles.statVal}>{wallet?.receivedCount ?? 0}</Text>
              <Text style={styles.statLbl}>Received (#)</Text>
            </View>
          </View>

          <Text style={styles.heroFoot}>
            Total traded: {wallet?.totalCoinsSent ?? 0} sent · {wallet?.totalCoinsReceived ?? 0} received · {wallet?.totalTransactions ?? 0} ledger records
          </Text>
        </LinearGradient>

        {/* Tabs */}
        <View style={styles.tabs}>
          {([
            ['send', 'Send / Trade', 'swap-horizontal'],
            ['buy', 'Buy Coins', 'card-outline'],
            ['vouchers', 'Vouchers', 'ticket-outline'],
            ['history', 'Ledger', 'receipt-outline'],
          ] as const).map(([key, label, icon]) => (
            <TouchableOpacity key={key} onPress={() => setTab(key)} style={[styles.tab, tab === key && styles.tabActive]}>
              <Ionicons name={icon} size={14} color={tab === key ? '#FFFFFF' : palette.inkSoft} />
              <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'send' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Send & Trade Coins (1:1)</Text>
            <Text style={styles.cardSub}>
              Send Coins to any member. Both your balance and their Coin balance & transfer count update instantly.
            </Text>

            {quickContacts.length > 0 && (
              <>
                <Text style={styles.label}>QUICK PICK RECIPIENT</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.contactRow}>
                  {quickContacts.map((person) => (
                    <TouchableOpacity
                      key={person.id}
                      onPress={() => {
                        transferReqId.current = null;
                        setRecipientBloomId(person.bloomId ?? '');
                      }}
                      style={[styles.contactPill, recipientBloomId === person.bloomId && styles.contactPillActive]}
                    >
                      <Text style={[styles.contactName, recipientBloomId === person.bloomId && { color: '#FFFFFF' }]}>
                        {person.name} {creatorMode && person.isCreator ? '★' : ''}
                      </Text>
                      <Text style={[styles.contactId, recipientBloomId === person.bloomId && { color: 'rgba(255,255,255,0.82)' }]}>
                        {person.bloomId}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}

            <Text style={styles.label}>RECIPIENT BLOOM ID</Text>
            <TextInput
              value={recipientBloomId}
              onChangeText={(v) => { transferReqId.current = null; setRecipientBloomId(v); }}
              autoCapitalize="characters"
              placeholder="e.g. BLOOM-123456 or BLOOM-DEMO01"
              placeholderTextColor={palette.inkMuted}
              style={styles.input}
            />

            <Text style={styles.label}>AMOUNT ({coinName.toUpperCase()})</Text>
            <View style={styles.presetRow}>
              {['10', '25', '50', '100'].map((val) => (
                <TouchableOpacity key={val} onPress={() => { transferReqId.current = null; setSendAmount(val); }} style={[styles.presetBtn, sendAmount === val && styles.presetBtnActive]}>
                  <Text style={[styles.presetText, sendAmount === val && { color: '#FFFFFF' }]}>{val}</Text>
                  <Text style={[styles.presetSub, sendAmount === val && { color: 'rgba(255,255,255,0.8)' }]}>₹{Number(val) * rate}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={sendAmount}
              onChangeText={(v) => { transferReqId.current = null; setSendAmount(v); }}
              keyboardType="number-pad"
              placeholder="Enter Coins to send"
              placeholderTextColor={palette.inkMuted}
              style={styles.input}
            />

            <TextInput
              value={sendNote}
              onChangeText={setSendNote}
              placeholder="Optional trade / gift note"
              placeholderTextColor={palette.inkMuted}
              maxLength={120}
              style={styles.input}
            />

            <TouchableOpacity
              disabled={busy || !recipientBloomId.trim() || Number(sendAmount) < 1}
              onPress={() => void runAction(async () => {
                transferReqId.current ??= `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
                const qty = Math.floor(Number(sendAmount));
                const res = await api.sendCoins({
                  recipientBloomId: recipientBloomId.trim().toUpperCase(),
                  amount: qty,
                  clientRequestId: transferReqId.current,
                  note: sendNote.trim(),
                });
                transferReqId.current = null;
                setSendNote('');
                Alert.alert(
                  'Transfer Complete',
                  `Sent ${qty} ${coinName} (₹${qty * rate}) to ${recipientBloomId.trim().toUpperCase()}.\nRecipient now has ${res.recipientWallet.totalCoins} Coins (${res.recipientWallet.receivedCount} received transfers).`
                );
              })}
              style={[styles.primaryBtn, (busy || !recipientBloomId.trim() || Number(sendAmount) < 1) && styles.disabled]}
            >
              <Ionicons name="paper-plane" size={17} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>
                {busy ? 'Processing…' : `Send ${Number(sendAmount) || 0} ${coinName} (₹${(Number(sendAmount) || 0) * rate})`}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {tab === 'buy' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Buy Real-Value Coins</Text>
            <Text style={styles.cardSub}>
              1 Coin = ₹{rate}. Minimum top-up: ₹{data?.config.minTopupRupees ?? 50}. All purchases are logged with unique transaction IDs.
            </Text>

            <Text style={styles.label}>PAYMENT METHOD</Text>
            <View style={styles.methodRow}>
              {([
                ['upi', 'UPI'],
                ['card', 'Card'],
                ['play_store', 'Play Store'],
                ['apple_pay', 'Apple Pay'],
              ] as const).map(([id, label]) => (
                <TouchableOpacity key={id} onPress={() => setPaymentMethod(id)} style={[styles.methodChip, paymentMethod === id && styles.methodActive]}>
                  <Text style={[styles.methodText, paymentMethod === id && { color: '#FFFFFF' }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.packGrid}>
              {(data?.packages ?? [{ coins: 50 }, { coins: 100 }, { coins: 200 }, { coins: 500 }, { coins: 1000 }]).map((pack) => (
                <TouchableOpacity
                  key={pack.coins}
                  disabled={busy}
                  onPress={() => {
                    if (!data?.sandboxEnabled) {
                      Alert.alert('Store billing required', 'Connect verified Google Play / App Store billing in production to complete real-money checkout.');
                      return;
                    }
                    Alert.alert(
                      `Purchase ${pack.coins} ${coinName}?`,
                      `Amount: ₹${pack.coins * rate} via ${paymentMethod.toUpperCase()} (Dev Sandbox Checkout).`,
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: `Pay ₹${pack.coins * rate}`,
                          onPress: () => void runAction(async () => {
                            const res = await api.purchaseCoinsSandbox(pack.coins, paymentMethod);
                            Alert.alert('Coins Credited!', `${res.coins} ${coinName} (₹${res.amountRupees}) added to your wallet. Order #${res.orderId.slice(-8)}`);
                          }),
                        },
                      ]
                    );
                  }}
                  style={styles.packCard}
                >
                  <Text style={styles.packCoins}>{pack.coins} 🪙</Text>
                  <Text style={styles.packPrice}>₹{pack.coins * rate}</Text>
                  <View style={styles.packBuyPill}>
                    <Text style={styles.packBuyText}>Buy Now</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.hint}>
              {data?.sandboxEnabled
                ? 'Development sandbox checkout is active so you can test purchases, vouchers, and 1:1 trading end-to-end.'
                : 'Production builds verify receipts via signed Google Play / App Store webhooks before crediting Coins.'}
            </Text>
          </View>
        )}

        {tab === 'vouchers' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Redeem a Coin Voucher</Text>
              <Text style={styles.cardSub}>
                Enter a Bloom Voucher code to instantly credit real-value Coins to your wallet.
              </Text>
              {data?.sandboxEnabled && (
                <View style={styles.promoBox}>
                  <Ionicons name="gift-outline" size={16} color={palette.mint} />
                  <Text style={styles.promoText}>
                    Test vouchers available: BLOOM-WELCOME-50 (₹50) · BLOOM-TRADE-100 (₹100)
                  </Text>
                </View>
              )}
              <TextInput
                value={redeemCode}
                onChangeText={setRedeemCode}
                autoCapitalize="characters"
                placeholder="Enter code (e.g. BLOOM-WELCOME-50)"
                placeholderTextColor={palette.inkMuted}
                style={styles.input}
              />
              <TouchableOpacity
                disabled={busy || redeemCode.trim().length < 5}
                onPress={() => void runAction(async () => {
                  const res = await api.redeemCoinVoucher(redeemCode.trim().toUpperCase());
                  setRedeemCode('');
                  Alert.alert('Voucher Redeemed!', `+${res.coins} ${coinName} (₹${res.amountRupees}) credited to your wallet!`);
                })}
                style={[styles.primaryBtn, { backgroundColor: palette.mint }, (busy || redeemCode.trim().length < 5) && styles.disabled]}
              >
                <Ionicons name="ticket" size={17} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>{busy ? 'Redeeming…' : 'Redeem Voucher'}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Create a Gift / Trade Voucher</Text>
              <Text style={styles.cardSub}>
                Convert Coins from your wallet into a shareable voucher code that any member can redeem.
              </Text>
              <TextInput
                value={createVoucherCoins}
                onChangeText={setCreateVoucherCoins}
                keyboardType="number-pad"
                placeholder="Coins (minimum 10)"
                placeholderTextColor={palette.inkMuted}
                style={styles.input}
              />
              <TextInput
                value={createVoucherNote}
                onChangeText={setCreateVoucherNote}
                placeholder="Voucher note (optional)"
                placeholderTextColor={palette.inkMuted}
                maxLength={100}
                style={styles.input}
              />
              <TouchableOpacity
                disabled={busy || Number(createVoucherCoins) < 10}
                onPress={() => void runAction(async () => {
                  const res = await api.createCoinVoucher(Math.floor(Number(createVoucherCoins)), createVoucherNote.trim());
                  setLastCreatedCode(res.voucher.code);
                  setCreateVoucherNote('');
                  Alert.alert('Voucher Created!', `Share code: ${res.voucher.code}\nValue: ${res.voucher.coins} Coins (₹${res.voucher.amountRupees})`);
                })}
                style={[styles.primaryBtn, { backgroundColor: palette.violet }, (busy || Number(createVoucherCoins) < 10) && styles.disabled]}
              >
                <Ionicons name="add-circle-outline" size={17} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Create ₹{(Number(createVoucherCoins) || 0) * rate} Voucher</Text>
              </TouchableOpacity>

              {lastCreatedCode && (
                <View style={styles.createdVoucherBox}>
                  <Text style={styles.createdVoucherLabel}>LATEST VOUCHER CODE (TAP TO COPY)</Text>
                  <Text selectable style={styles.createdVoucherCode}>{lastCreatedCode}</Text>
                </View>
              )}
            </View>

            {(data?.vouchers.length ?? 0) > 0 && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Your Vouchers</Text>
                {data?.vouchers.map((v) => (
                  <View key={v.code} style={styles.voucherRow}>
                    <View style={{ flex: 1 }}>
                      <Text selectable style={styles.voucherCode}>{v.code}</Text>
                      <Text style={styles.voucherMeta}>
                        {v.coins} Coins (₹{(v.amountPaise / 100).toFixed(0)}) · {v.relation === 'created' ? 'Created' : 'Redeemed'} · {v.status.toUpperCase()}
                      </Text>
                    </View>
                    {v.relation === 'created' && v.status === 'active' && (
                      <TouchableOpacity
                        disabled={busy}
                        onPress={() => void runAction(async () => {
                          await api.cancelCoinVoucher(v.code);
                          Alert.alert('Voucher cancelled', `${v.coins} Coins refunded to your wallet.`);
                        })}
                        style={styles.cancelVoucherBtn}
                      >
                        <Text style={styles.cancelVoucherText}>Refund</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        {tab === 'history' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Transaction History</Text>
            <View style={styles.filterRow}>
              {([
                ['all', 'All'],
                ['sent', 'Sent'],
                ['received', 'Received'],
                ['purchase', 'Bought'],
                ['voucher', 'Vouchers'],
              ] as const).map(([key, label]) => (
                <TouchableOpacity key={key} onPress={() => setHistoryFilter(key)} style={[styles.filterChip, historyFilter === key && styles.filterActive]}>
                  <Text style={[styles.filterText, historyFilter === key && { color: '#FFFFFF' }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {filteredTx.length === 0 ? (
              <Text style={styles.hint}>No transactions in this category yet.</Text>
            ) : (
              filteredTx.map((tx) => {
                const positive = tx.netCoins > 0;
                return (
                  <View key={tx.id} style={styles.txRow}>
                    <View style={[styles.txIcon, positive ? styles.txIn : styles.txOut]}>
                      <Ionicons name={positive ? 'arrow-down' : 'arrow-up'} size={15} color={positive ? palette.mint : palette.coral} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.txTitle}>
                        {tx.type.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                        {tx.counterpartyName ? ` · ${tx.counterpartyName}` : ''}
                      </Text>
                      <Text style={styles.txMeta}>
                        {tx.note || (tx.counterpartyBloomId ? tx.counterpartyBloomId : tx.referenceId || tx.id)}
                      </Text>
                      <Text style={styles.txDate}>{new Date(tx.createdAt).toLocaleString()}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.txAmount, positive ? { color: palette.mint } : { color: palette.coral }]}>
                        {positive ? '+' : ''}{tx.netCoins} 🪙
                      </Text>
                      <Text style={styles.txRupees}>₹{((tx.monetaryPaise || Math.abs(tx.netCoins) * rate * 100) / 100).toFixed(2)}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, marginBottom: 10 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  creatorChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.coralSoft, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 15 },
  creatorChipText: { color: palette.coral, fontSize: 10, fontWeight: '900' },
  content: { paddingHorizontal: 18, paddingBottom: 32, gap: 13 },
  hero: { borderRadius: 26, padding: 19, ...shadow.card },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  heroKicker: { color: 'rgba(255,255,255,0.72)', fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  heroCoins: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', marginTop: 4 },
  heroValue: { color: '#F9D58B', fontSize: 13, fontWeight: '900', marginTop: 2 },
  heroIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  statGrid: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, paddingVertical: 11, marginTop: 15 },
  statCell: { flex: 1, alignItems: 'center' },
  statVal: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  statLbl: { color: 'rgba(255,255,255,0.7)', fontSize: 8.5, fontWeight: '700', marginTop: 2 },
  statDiv: { width: 1, height: 26, backgroundColor: 'rgba(255,255,255,0.18)' },
  heroFoot: { color: 'rgba(255,255,255,0.72)', fontSize: 9, textAlign: 'center', marginTop: 10 },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: { flex: 1, height: 40, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  tabActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  tabText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '900' },
  tabTextActive: { color: '#FFFFFF' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 17, borderWidth: 1, borderColor: palette.line },
  cardTitle: { color: palette.ink, fontSize: 16, fontWeight: '900' },
  cardSub: { color: palette.inkSoft, fontSize: 10.5, lineHeight: 16, marginTop: 4 },
  label: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 13, marginBottom: 6 },
  contactRow: { gap: 8, paddingBottom: 4 },
  contactPill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line },
  contactPillActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  contactName: { color: palette.ink, fontSize: 11, fontWeight: '900' },
  contactId: { color: palette.inkMuted, fontSize: 8.5, marginTop: 2 },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  presetBtn: { flex: 1, paddingVertical: 9, borderRadius: 14, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line, alignItems: 'center' },
  presetBtnActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  presetText: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  presetSub: { color: palette.inkMuted, fontSize: 8.5, marginTop: 1 },
  input: { backgroundColor: palette.surfaceAlt, borderRadius: 14, borderWidth: 1, borderColor: palette.line, minHeight: 46, paddingHorizontal: 13, color: palette.ink, fontSize: 12, marginTop: 8 },
  primaryBtn: { marginTop: 14, height: 48, borderRadius: 24, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  disabled: { opacity: 0.45 },
  methodRow: { flexDirection: 'row', gap: 7 },
  methodChip: { flex: 1, height: 36, borderRadius: 12, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  methodActive: { backgroundColor: palette.ink, borderColor: palette.ink },
  methodText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800' },
  packGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 14 },
  packCard: { width: '48.2%', borderRadius: 18, padding: 14, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line, alignItems: 'center' },
  packCoins: { color: palette.ink, fontSize: 16, fontWeight: '900' },
  packPrice: { color: palette.coral, fontSize: 14, fontWeight: '900', marginTop: 4 },
  packBuyPill: { marginTop: 9, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: palette.coral },
  packBuyText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900' },
  hint: { color: palette.inkMuted, fontSize: 10, lineHeight: 15, marginTop: 12 },
  promoBox: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: palette.mintSoft, padding: 10, borderRadius: 13, marginTop: 10 },
  promoText: { color: '#285F4E', fontSize: 9.5, fontWeight: '800', flex: 1 },
  createdVoucherBox: { marginTop: 12, padding: 13, borderRadius: 15, backgroundColor: palette.goldSoft, alignItems: 'center' },
  createdVoucherLabel: { color: '#8F6A21', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.8 },
  createdVoucherCode: { color: palette.ink, fontSize: 19, fontWeight: '900', letterSpacing: 1.5, marginTop: 4 },
  voucherRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: palette.line },
  voucherCode: { color: palette.ink, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.6 },
  voucherMeta: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  cancelVoucherBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 12, backgroundColor: '#FFE9ED' },
  cancelVoucherText: { color: palette.danger, fontSize: 10, fontWeight: '900' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, marginBottom: 10 },
  filterChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 12, backgroundColor: palette.surfaceAlt },
  filterActive: { backgroundColor: palette.ink },
  filterText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800' },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: palette.line },
  txIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  txIn: { backgroundColor: palette.mintSoft },
  txOut: { backgroundColor: palette.coralSoft },
  txTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '900' },
  txMeta: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  txDate: { color: palette.inkMuted, fontSize: 8.5, marginTop: 2 },
  txAmount: { fontSize: 13, fontWeight: '900' },
  txRupees: { color: palette.inkMuted, fontSize: 9.5, fontWeight: '700', marginTop: 2 },
});

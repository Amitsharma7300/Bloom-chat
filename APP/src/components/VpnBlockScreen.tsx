import React from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, Text, TouchableOpacity, View } from './ThemedPrimitives';
import BloomLogo from './BloomLogo';
import { palette, shadow } from '../constants/theme';

interface Props {
  checking?: boolean;
  onRetry: () => void;
}

export default function VpnBlockScreen({ checking = false, onRetry }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28 }]}>
      <BloomLogo />
      <View style={styles.card}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-outline" size={38} color={palette.danger} />
        </View>
        <Text style={styles.eyebrow}>VPN DETECTED</Text>
        <Text style={styles.title}>App is not able to work while the VPN is turned on</Text>
        <Text style={styles.body}>
          Please turn off your VPN or proxy connection in your phone settings and tap Retry to open Bloom.
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={checking}
          onPress={onRetry}
          activeOpacity={0.86}
          style={[styles.btnShadow, checking && { opacity: 0.6 }]}
        >
          <LinearGradient colors={['#A52A4D', '#73112D']} style={styles.btn}>
            <Ionicons name="refresh" size={18} color="#FFFFFF" />
            <Text style={styles.btnText}>{checking ? 'Checking connection…' : 'Retry'}</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: palette.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 28,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.line,
    padding: 24,
    alignItems: 'center',
    ...shadow.card,
  },
  iconWrap: {
    width: 74,
    height: 74,
    borderRadius: 26,
    backgroundColor: '#FFE9ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  eyebrow: {
    color: palette.danger,
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  title: {
    color: palette.ink,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 8,
  },
  body: {
    color: palette.inkSoft,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 10,
  },
  btnShadow: { width: '100%', marginTop: 22, ...shadow.coral },
  btn: {
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
});


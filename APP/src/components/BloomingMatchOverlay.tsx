import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { Ionicons, LinearGradient, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { palette, shadow } from '../constants/theme';
import type { ChatMode, Partner } from '../types/chat';
import type { MatchPreference } from './MatchPreferenceModal';

interface Props {
  visible: boolean;
  mode: ChatMode;
  preference: MatchPreference;
  onFindMatch: () => Promise<Partner | null>;
  onCancel: () => void;
  onMatch: (partner: Partner) => void;
}

const PETALS = [
  { color: '#A71948', angle: 0 },
  { color: '#7B61C8', angle: 60 },
  { color: '#F08A5D', angle: 120 },
  { color: '#F2B84B', angle: 180 },
  { color: '#43A982', angle: 240 },
  { color: '#D94F7C', angle: 300 },
] as const;

export default function BloomingMatchOverlay({
  visible,
  mode,
  preference,
  onFindMatch,
  onCancel,
  onMatch,
}: Props) {
  const [elapsed, setElapsed] = useState(1);

  const fade = useRef(new Animated.Value(0)).current;
  const bloom = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const ripple1 = useRef(new Animated.Value(0)).current;
  const ripple2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setElapsed(1);
      fade.setValue(0);
      bloom.setValue(0);
      spin.setValue(0);
      ripple1.setValue(0);
      ripple2.setValue(0);
      return;
    }

    // Smooth entry fade + initial flower bloom opening
    Animated.timing(fade, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();

    // Organic petal bloom breathing loop (bud -> full bloom -> gentle breathe)
    const bloomLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(bloom, {
          toValue: 1,
          duration: 1350,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(bloom, {
          toValue: 0.42,
          duration: 1250,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    bloomLoop.start();

    // Gentle continuous flower rotation
    const spinLoop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 14000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    spinLoop.start();

    // Staggered outward blooming glow waves
    const makeRipple = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration: 1900,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(val, { toValue: 0, duration: 0, useNativeDriver: true }),
        ])
      );

    const r1 = makeRipple(ripple1, 0);
    const r2 = makeRipple(ripple2, 950);
    r1.start();
    r2.start();

    const clock = setInterval(() => setElapsed((x) => x + 1), 1000);
    let stopped = false;
    let busy = false;

    const search = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const partner = await onFindMatch();
        if (partner && !stopped) {
          stopped = true;
          onMatch(partner);
        }
      } catch {
        /* retry while searching */
      } finally {
        busy = false;
      }
    };

    void search();
    const retry = setInterval(() => { void search(); }, 3000);

    return () => {
      stopped = true;
      bloomLoop.stop();
      spinLoop.stop();
      r1.stop();
      r2.stop();
      clearInterval(clock);
      clearInterval(retry);
    };
  }, [bloom, fade, onFindMatch, onMatch, ripple1, ripple2, spin, visible]);

  if (!visible) return null;

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const petalSpread = bloom.interpolate({ inputRange: [0, 1], outputRange: [-11, -30] });
  const petalScale = bloom.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1.06] });
  const centerScale = bloom.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.12] });
  const modeIcon: keyof typeof Ionicons.glyphMap =
    mode === 'Video' ? 'videocam' : mode === 'Voice' ? 'call' : 'chatbubble-ellipses';

  return (
    <Animated.View style={[styles.backdrop, { opacity: fade }]} pointerEvents="auto">
      <View style={styles.card}>
        <View style={styles.topRow}>
          <View style={styles.modePill}>
            <Ionicons name={modeIcon} size={13} color={palette.coral} />
            <Text style={styles.modeText}>{mode} · {preference}</Text>
          </View>
          <TouchableOpacity accessibilityLabel="Cancel search" onPress={onCancel} style={styles.closeBtn}>
            <Ionicons name="close" size={18} color={palette.ink} />
          </TouchableOpacity>
        </View>

        {/* Animated Blooming Bloom Logo */}
        <View style={styles.bloomStage}>
          <Animated.View
            style={[
              styles.ripple,
              {
                opacity: ripple1.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.45, 0] }),
                transform: [{ scale: ripple1.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.65] }) }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.ripple,
              styles.rippleSecond,
              {
                opacity: ripple2.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.38, 0] }),
                transform: [{ scale: ripple2.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.65] }) }],
              },
            ]}
          />

          <Animated.View style={[styles.flowerWrap, { transform: [{ rotate }] }]}>
            {PETALS.map((petal) => (
              <Animated.View
                key={petal.angle}
                style={[
                  styles.petalAnchor,
                  {
                    transform: [
                      { rotate: `${petal.angle}deg` },
                      { translateY: petalSpread },
                      { scale: petalScale },
                    ],
                  },
                ]}
              >
                <View style={[styles.petal, { backgroundColor: petal.color }]} />
              </Animated.View>
            ))}

            <Animated.View style={{ transform: [{ scale: centerScale }] }}>
              <LinearGradient colors={['#FFF4C7', '#F2B84B']} style={styles.flowerCenter} />
            </Animated.View>
          </Animated.View>
        </View>

        <Text style={styles.title}>Finding someone awesome...</Text>
        <Text style={styles.subtitle}>Stay right here — your match is blooming now.</Text>

        <View style={styles.livePill}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>Searching live • {elapsed}s</Text>
        </View>

        <TouchableOpacity accessibilityRole="button" onPress={onCancel} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>Cancel search</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...(StyleSheet.absoluteFill as object),
    backgroundColor: 'rgba(26, 8, 17, 0.46)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    zIndex: 50,
  },
  card: {
    width: '100%',
    maxWidth: 348,
    backgroundColor: palette.canvas,
    borderRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.line,
    ...shadow.card,
  },
  topRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.coralSoft,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
  },
  modeText: { color: palette.coral, fontSize: 10.5, fontWeight: '900' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bloomStage: {
    width: 184,
    height: 184,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  ripple: {
    position: 'absolute',
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: 'rgba(240, 100, 130, 0.28)',
    borderWidth: 1.5,
    borderColor: 'rgba(167, 25, 72, 0.35)',
  },
  rippleSecond: {
    backgroundColor: 'rgba(242, 184, 75, 0.22)',
    borderColor: 'rgba(123, 97, 200, 0.3)',
  },
  flowerWrap: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  petalAnchor: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  petal: {
    width: 28,
    height: 40,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
  flowerCenter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  title: {
    color: palette.ink,
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  subtitle: {
    color: palette.inkSoft,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 5,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.mintSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 15,
    marginTop: 14,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.mint },
  liveText: { color: '#285F4E', fontSize: 10.5, fontWeight: '900' },
  cancelBtn: {
    marginTop: 14,
    alignSelf: 'stretch',
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: palette.inkSoft, fontSize: 12, fontWeight: '800' },
});

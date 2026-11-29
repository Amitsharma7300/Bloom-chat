import React from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { palette } from '../constants/theme';

export default function ComingSoonScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
      </View>
      <View style={styles.center}>
        <View style={styles.iconWrap}>
          <Ionicons name="add" size={34} color={palette.coral} />
        </View>
        <Text style={styles.title}>Coming Soon</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 60 },
  iconWrap: { width: 68, height: 68, borderRadius: 24, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { color: palette.ink, fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },
});

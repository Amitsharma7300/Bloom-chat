import React from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { Ionicons } from './ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '../constants/theme';

export type BottomTab = 'home' | 'search' | 'create' | 'chats' | 'profile';

const tabs: { key: BottomTab; label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'search', label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  { key: 'create', label: 'Create', icon: 'add', activeIcon: 'add' },
  { key: 'chats', label: 'Chats', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles' },
  { key: 'profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
];

export default function BottomNavigation({ active, onSelect, unreadChats = 0 }: { active: BottomTab; onSelect: (tab: BottomTab) => void; unreadChats?: number }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 7) }]} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const selected = active === tab.key;
        if (tab.key === 'create') {
          return (
            <TouchableOpacity
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel="Create post"
              onPress={() => onSelect(tab.key)}
              activeOpacity={0.82}
              style={styles.tab}
            >
              <LinearGradient
                colors={selected ? ['#8E1838', '#5B1028'] : ['#F06482', '#A52A4D']}
                style={styles.plusButton}
              >
                <Ionicons name="add" size={24} color="#FFFFFF" />
              </LinearGradient>
            </TouchableOpacity>
          );
        }
        return (
          <TouchableOpacity
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.key === 'chats' && unreadChats > 0 ? `${tab.label}, ${unreadChats} unread messages` : tab.label}
            onPress={() => onSelect(tab.key)}
            activeOpacity={0.75}
            style={styles.tab}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={selected ? tab.activeIcon : tab.icon} size={21} color={selected ? palette.coral : palette.inkMuted} />
              {tab.key === 'chats' && unreadChats > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>{unreadChats > 99 ? '99+' : unreadChats}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.label, selected && styles.labelSelected]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: 8, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: palette.line },
  tab: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', gap: 3 },
  iconWrap: { position: 'relative' },
  unreadBadge: { position: 'absolute', right: -13, top: -8, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: palette.danger, borderWidth: 1.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  plusButton: { width: 40, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  label: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '700' },
  labelSelected: { color: palette.coral, fontWeight: '900' },
});

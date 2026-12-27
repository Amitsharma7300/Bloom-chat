import { Alert, Linking } from 'react-native';

export const LEGAL_URLS = {
  privacy: 'https://www.bloomchat.in/privacy',
  terms: 'https://www.bloomchat.in/terms',
} as const;

export async function openLegalPage(section: keyof typeof LEGAL_URLS) {
  try { await Linking.openURL(LEGAL_URLS[section]); }
  catch { Alert.alert('Could not open page', 'Check your connection and try again.'); }
}

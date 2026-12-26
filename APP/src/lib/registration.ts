import AsyncStorage from '@react-native-async-storage/async-storage';

const GENDER_KEY = '@bloom/registered-gender';
const DO_NOT_ASK_GENDER_KEY = '@bloom/gender-do-not-ask';

export type RegisteredGender = 'Man' | 'Woman';

export async function loadRegisteredGender(): Promise<RegisteredGender | null> {
  const value = await AsyncStorage.getItem(GENDER_KEY);
  return value === 'Man' || value === 'Woman' ? value : null;
}

export async function saveRegisteredGender(gender: RegisteredGender) {
  await AsyncStorage.setItem(GENDER_KEY, gender);
}

export async function loadGenderDoNotAsk(): Promise<boolean> {
  const value = await AsyncStorage.getItem(DO_NOT_ASK_GENDER_KEY);
  return value === 'true';
}

export async function saveGenderDoNotAsk(doNotAsk: boolean) {
  await AsyncStorage.setItem(DO_NOT_ASK_GENDER_KEY, doNotAsk ? 'true' : 'false');
}

export async function clearRegistration() {
  await AsyncStorage.multiRemove([GENDER_KEY, DO_NOT_ASK_GENDER_KEY, 'bloom.legal.accepted', 'bloom.privacy.capture_guard.v1']);
}

import AsyncStorage from '@react-native-async-storage/async-storage';

const GENDER_KEY = '@bloom/registered-gender';
const DO_NOT_ASK_GENDER_KEY = '@bloom/gender-do-not-ask';
const CREATOR_MODE_KEY = '@bloom/creator-mode';
const AGE_CONFIRMED_PREFIX = '@bloom/age-confirmed:';
const LOCATION_PROMPT_DONE_KEY = '@bloom/location-prompt-done';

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

export async function loadCreatorMode(): Promise<boolean> {
  const value = await AsyncStorage.getItem(CREATOR_MODE_KEY);
  return value === 'true';
}

export async function saveCreatorMode(enabled: boolean) {
  await AsyncStorage.setItem(CREATOR_MODE_KEY, enabled ? 'true' : 'false');
}

export async function loadAgeConfirmed(userId: string): Promise<boolean> {
  const value = await AsyncStorage.getItem(`${AGE_CONFIRMED_PREFIX}${userId}`);
  return value === 'true';
}

export async function saveAgeConfirmed(userId: string, confirmed: boolean) {
  await AsyncStorage.setItem(`${AGE_CONFIRMED_PREFIX}${userId}`, confirmed ? 'true' : 'false');
}

export async function loadLocationPromptDone(): Promise<boolean> {
  const value = await AsyncStorage.getItem(LOCATION_PROMPT_DONE_KEY);
  return value === 'true';
}

export async function saveLocationPromptDone(done: boolean) {
  await AsyncStorage.setItem(LOCATION_PROMPT_DONE_KEY, done ? 'true' : 'false');
}

export async function clearRegistration() {
  await AsyncStorage.multiRemove([GENDER_KEY, DO_NOT_ASK_GENDER_KEY, LOCATION_PROMPT_DONE_KEY]);
}

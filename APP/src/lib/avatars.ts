import type { Gender } from '../types/chat';

export const AVATAR_COUNTS: Record<Gender, number> = { Man: 13, Woman: 10, Other: 1 };

export function avatarsForGender(gender: Gender): string[] {
  return Array.from({ length: AVATAR_COUNTS[gender] }, (_, index) => `bloom-avatar://${gender.toLowerCase()}/${index}`);
}

export const GENDER_AVATARS: Record<Gender, string> = {
  Man: 'bloom-avatar://man/0',
  Woman: 'bloom-avatar://woman/0',
  Other: 'bloom-avatar://other/0',
};

export function avatarFor(gender: Gender, avatar?: string | null) {
  const value = avatar?.trim();
  if (!value) return GENDER_AVATARS[gender];
  if (value.startsWith('data:image/')) return value;
  if (value.startsWith('bloom-avatar://')) {
    const match = /^bloom-avatar:\/\/(man|woman|other)\/(0|[1-9]\d*)$/.exec(value);
    return match && match[1] === gender.toLowerCase() && Number(match[2]) < AVATAR_COUNTS[gender] ? value : GENDER_AVATARS[gender];
  }
  // Existing accounts have stable URLs, so hash them to one of the new
  // illustrated portraits without displaying the old generated face or photo.
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `bloom-avatar://${gender.toLowerCase()}/${(hash >>> 0) % AVATAR_COUNTS[gender]}`;
}

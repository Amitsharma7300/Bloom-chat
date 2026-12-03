import type { Gender } from '../types/chat';

export const GENDER_AVATARS: Record<Gender, string> = {
  Man: 'bloom-avatar://man/0',
  Woman: 'bloom-avatar://woman/0',
  Other: 'bloom-avatar://other/0',
};

export interface AvatarChoice {
  uri: string;
  gender: Gender;
  label: string;
}

export const AVATAR_CHOICES: AvatarChoice[] = [
  { uri: 'bloom-avatar://woman/0', gender: 'Woman', label: 'Rose' },
  { uri: 'bloom-avatar://woman/1', gender: 'Woman', label: 'Velvet' },
  { uri: 'bloom-avatar://man/0', gender: 'Man', label: 'Harbor' },
  { uri: 'bloom-avatar://man/1', gender: 'Man', label: 'Cedar' },
  { uri: 'bloom-avatar://other/0', gender: 'Other', label: 'Aurora' },
];

export function isCustomPhotoAvatar(avatar?: string | null): boolean {
  const value = avatar?.trim() ?? '';
  return (
    value.startsWith('data:image/') ||
    value.startsWith('https://') ||
    value.startsWith('http://') ||
    value.startsWith('file://')
  );
}

export function avatarFor(gender: Gender, avatar?: string | null) {
  const value = avatar?.trim();
  if (!value) return GENDER_AVATARS[gender];
  if (isCustomPhotoAvatar(value)) return value;
  if (value.startsWith('bloom-avatar://')) return value;
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `bloom-avatar://${gender.toLowerCase()}/${(hash >>> 0) % (gender === 'Other' ? 1 : 2)}`;
}

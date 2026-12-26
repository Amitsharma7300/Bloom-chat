import type { SessionUser } from '../types/chat';

export function profileCompletion(user: SessionUser) {
  const real = (value?: string) => Boolean(value?.trim() && !['private', 'unknown', 'unknown city', 'not set', 'not set yet'].includes(value.trim().toLowerCase()));
  const requirements = [
    { label: 'Confirm your name', weight: 10, complete: Boolean(user.nameConfirmed && real(user.name)) },
    { label: 'Select gender', weight: 10, complete: ['Man', 'Woman', 'Other'].includes(user.gender) },
    { label: 'Choose a profile picture', weight: 20, complete: Boolean(user.pictureSelected && user.avatar) },
    { label: 'Confirm your actual age', weight: 20, complete: Boolean(user.ageConfirmed && user.age >= 18 && user.age <= 120) },
    { label: 'Add your location', weight: 20, complete: real(user.city) && real(user.country) },
    { label: 'Add interests', weight: 20, complete: user.interests.some(value => real(value)) },
  ];
  return { percent: requirements.reduce((sum, item) => sum + (item.complete ? item.weight : 0), 0), remaining: requirements.filter(item => !item.complete).map(item => item.label) };
}

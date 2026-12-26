export const MAX_PROFILE_REMINDERS_PER_LAUNCH = 2;
export function nextProfileReminder(percent: number, ageConfirmed: boolean, shown: number): 'age' | 'profile' | null {
  if (percent >= 100 || shown >= MAX_PROFILE_REMINDERS_PER_LAUNCH) return null;
  return shown === 0 && !ageConfirmed ? 'age' : 'profile';
}

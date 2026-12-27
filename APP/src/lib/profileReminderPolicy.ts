export const MAX_PROFILE_REMINDERS_PER_LAUNCH = 2;
export const PROFILE_REMINDER_THRESHOLD = 80;
export function nextProfileReminder(percent: number, ageConfirmed: boolean, shown: number): 'age' | 'profile' | null {
  if (percent >= PROFILE_REMINDER_THRESHOLD || shown >= MAX_PROFILE_REMINDERS_PER_LAUNCH) return null;
  return shown === 0 && !ageConfirmed ? 'age' : 'profile';
}

export type SubscriptionPlan = 'weekly' | 'monthly';

// Monthly means one India calendar month, preserving the local activation
// time and clamping month-end dates (January 31 -> February 28/29).
export function subscriptionExpiry(base: string, plan: SubscriptionPlan): string {
  const instant = new Date(base);
  if (!Number.isFinite(instant.getTime())) throw new Error('Invalid subscription start time');
  if (plan === 'weekly') return new Date(instant.getTime() + 7 * 86400000).toISOString();
  const offset = 330 * 60000;
  const india = new Date(instant.getTime() + offset);
  const day = india.getUTCDate();
  india.setUTCDate(1);
  india.setUTCMonth(india.getUTCMonth() + 1);
  const finalDay = new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth() + 1, 0)).getUTCDate();
  india.setUTCDate(Math.min(day, finalDay));
  return new Date(india.getTime() - offset).toISOString();
}

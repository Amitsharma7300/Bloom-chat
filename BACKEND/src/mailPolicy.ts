import { db } from './database.js';

export const MAIL_WORD_LIMIT = 200;
export const REPEAT_MAIL_COINS = 10;
export function mailWords(subject: string, body: string) {
  return `${subject} ${body}`.trim().split(/\s+/u).filter(Boolean).length;
}
export function mailQuote(senderId: string, recipientId: string) {
  const used = Boolean(db.prepare('SELECT 1 FROM mail_send_history WHERE sender_id=? AND recipient_id=? LIMIT 1').get(senderId, recipientId));
  const wallet = db.prepare('SELECT purchased_coins + earned_coins AS coins FROM coin_wallets WHERE user_id=?').get(senderId) as { coins: number } | undefined;
  return { cost: used ? REPEAT_MAIL_COINS : 0, balance: wallet?.coins ?? 0, wordLimit: MAIL_WORD_LIMIT, firstMailFree: !used };
}

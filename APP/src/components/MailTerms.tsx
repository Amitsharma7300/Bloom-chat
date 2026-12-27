import { Text } from './ThemedPrimitives';
import { palette } from '../constants/theme';
import { mailWords, MAIL_WORD_LIMIT } from '../lib/mailPolicy';

export default function MailTerms({ subject, body }: { recipientId: string; subject: string; body: string }) {
  const words = mailWords(subject, body);
  if (!subject.trim() && !body.trim()) return null;
  return <Text accessibilityLiveRegion="polite" style={{ paddingVertical: 8, color: words > MAIL_WORD_LIMIT ? palette.danger : palette.inkSoft }}>{words} words</Text>;
}

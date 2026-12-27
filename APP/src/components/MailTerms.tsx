import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Text, TouchableOpacity, View } from './ThemedPrimitives';
import { palette } from '../constants/theme';
import * as api from '../lib/api';
import { mailWords, MAIL_WORD_LIMIT } from '../lib/mailPolicy';

export default function MailTerms({ recipientId, subject, body }: { recipientId: string; subject: string; body: string }) {
  const [quote, setQuote] = useState<api.MailQuote | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setQuote(null); setError(false);
    void api.getMailQuote(recipientId).then(value => { if (active) setQuote(value); }).catch(() => { if (active) setError(true); });
    const listener = AppState.addEventListener('change', state => { if (state === 'active') setReload(value => value + 1); });
    return () => { active = false; listener.remove(); };
  }, [recipientId, reload]);
  const words = mailWords(subject, body);
  return <View style={{ gap: 5, paddingVertical: 8 }}>
    <Text accessibilityLiveRegion="polite" style={{ color: words > MAIL_WORD_LIMIT ? palette.danger : palette.inkSoft }}>{words}/{MAIL_WORD_LIMIT} words, including subject</Text>
    <Text style={{ color: palette.inkSoft }}>{quote ? quote.cost === 0 ? 'First mail to this user is free. Further mails cost 10 Coins each.' : `This mail costs ${quote.cost} Coins. Balance: ${quote.balance} Coins.` : error ? 'Could not load the mail price. It will be checked before sending.' : 'Checking mail price…'}</Text>
    {quote && quote.balance < quote.cost && <Text style={{ color: palette.danger }}>You need 10 Coins to send another mail to this user.</Text>}
    {error && <TouchableOpacity onPress={() => setReload(value => value + 1)}><Text style={{ color: palette.coral }}>Retry price check</Text></TouchableOpacity>}
  </View>;
}

import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Moon } from '@/components/moon';
import { Button, Card, Field, Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { useSession } from '@/session';
import { shareApp, shareLink, trackShare } from '@/share';

// "Share Ailu" from the profile (the app's settings): a ready message with the store link, which the
// person can change before the system share sheet opens (WhatsApp, Telegram, Instagram, SMS...).
export default function ShareAilu() {
  const s = useStrings();
  const locale = useSession().user?.locale;
  const link = shareLink(locale);
  const original = useMemo(() => s.shareMessage(link), [s, link]);
  const [message, setMessage] = useState(original);
  const [sending, setSending] = useState(false);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    trackShare('opened', locale);
    // Counted once per visit to the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async () => {
    setSending(true);
    // Without the link the message can't bring anyone in, so it goes back at the end.
    const text = message.includes(link) ? message.trim() : `${message.trim()} ${link}`.trim();
    try {
      if (await shareApp(text, s.shareOpen, locale)) setShared(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen>
      <TopBar title={s.shareTitle} onBack={() => router.back()} />
      <View style={styles.hero}>
        <Moon fill={1} glow />
      </View>
      <T variant="secondary">{s.shareIntro}</T>
      <Field
        label={s.shareMessageLabel}
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={600}
        style={styles.message}
      />
      <T variant="small">{s.shareLinkNote}</T>
      {message !== original && <Button title={s.shareReset} variant="ghost" onPress={() => setMessage(original)} />}
      <Button title={s.shareSend} onPress={send} loading={sending} />
      {shared && (
        <Card tone="pink">
          <T style={styles.center}>
            {s.shareThanks}
          </T>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: Spacing.two },
  message: { minHeight: 140, textAlignVertical: 'top' },
  center: { textAlign: 'center' },
});

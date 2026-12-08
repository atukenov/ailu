import { StyleSheet, Text, View } from 'react-native';

import { Card, T } from '@/components/ui';
import { Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { insightFor } from '@/insights';
import { useSession } from '@/session';

// "Инсайт дня" on Today: one short relationship thought and a small thing to try, the same for both partners.
export function InsightCard({ date }: { date: string }) {
  const s = useStrings();
  const locale = useSession().user?.locale;
  const insight = insightFor(date);
  const copy = locale === 'kk' ? insight.kk : insight.ru;
  return (
    // Each text may shrink to the card's width and wrap; otherwise iOS can measure it on one line, past the
    // card's edge, where the card's overflow cuts it off.
    <Card tone="mint">
      <View style={styles.head}>
        <View style={styles.emoji} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.emojiText} maxFontSizeMultiplier={1.2}>{insight.emoji}</Text>
        </View>
        <View style={styles.headText}>
          <T variant="label">{s.insightKicker}</T>
          <T variant="heading" style={styles.wrap}>
            {copy.title}
          </T>
        </View>
      </View>
      <T variant="secondary" style={styles.wrap}>
        {copy.text}
      </T>
      <View style={styles.try}>
        <T variant="small" style={styles.tryLabel}>
          {s.insightTry}
        </T>
        <T style={styles.wrap}>{copy.tryToday}</T>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headText: { flex: 1, minWidth: 0, gap: Spacing.one },
  wrap: { flexShrink: 1 },
  emoji: {
    width: 48,
    height: 48,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Tones.mint.wash[0],
    borderWidth: 1,
    borderColor: Tones.mint.border,
  },
  emojiText: { fontSize: 26 },
  try: {
    alignSelf: 'stretch',
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  tryLabel: { color: Tones.mint.color, fontWeight: '600' },
});

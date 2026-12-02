import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { RecipeState, RecipeStates } from '@/api/types';
import { Burst, Pop, tapFeedback } from '@/components/motion';
import { isOpen, MEAL_TONE, opensWith, stateOf, useLockedHint, useRecipeText } from '@/components/recipes';
import { Button, Card, Centered, ErrorText, RoundButton, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { findRecipe, type Recipe } from '@/recipes';
import { openPaywall } from '@/upsells';

export default function RecipeScreen() {
  const s = useStrings();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = findRecipe(id);
  const query = useQuery({ queryKey: ['recipes'], queryFn: api.recipes });

  if (!recipe)
    return (
      <Screen>
        <TopBar title={s.recipes} onBack={() => router.back()} />
        <T variant="secondary">{s.errors.recipe_not_found}</T>
      </Screen>
    );
  if (query.isPending) return <Centered />;
  return <RecipeView recipe={recipe} data={query.data} error={query.error} />;
}

function RecipeView({ recipe, data, error }: { recipe: Recipe; data: RecipeStates | undefined; error: unknown }) {
  const s = useStrings();
  const queryClient = useQueryClient();
  const text = useRecipeText(recipe);
  const tone = MEAL_TONE[recipe.meal];
  const st = stateOf(data, recipe.id);
  const open = isOpen(data, recipe.id);
  const hint = useLockedHint(data);
  // Ticked ingredients stay on this screen only: a shopping or "got it out" list while cooking.
  const [have, setHave] = useState<Set<number>>(() => new Set());
  const [burst, setBurst] = useState(0);

  const put = (next: RecipeState) =>
    queryClient.setQueryData<RecipeStates>(['recipes'], (old) =>
      old ? { ...old, items: old.items.map((r) => (r.id === next.id ? next : r)) } : old,
    );
  const save = useMutation({ mutationFn: (on: boolean) => api.saveRecipe(recipe.id, on), onSuccess: put });
  const cook = useMutation({
    mutationFn: (on: boolean) => api.cookRecipe(recipe.id, on),
    onSuccess: (next, on) => {
      put(next);
      if (on) {
        setBurst((n) => n + 1);
        if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    },
  });

  const toggle = (i: number) => {
    tapFeedback();
    setHave((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  return (
    <Screen>
      <TopBar
        title={s.recipeMeals[recipe.meal]}
        onBack={() => router.back()}
        right={
          open ? (
            <RoundButton
              label={st?.saved ? s.recipeUnsave : s.recipeSave}
              glyph={st?.saved ? '♥' : '♡'}
              active={st?.saved}
              onPress={() => save.mutate(!st?.saved)}
            />
          ) : undefined
        }
      />

      <Card tone={tone}>
        <View style={styles.hero}>
          <Pop>
            <View style={[styles.emoji, { backgroundColor: Tones[tone].wash[0], borderColor: Tones[tone].border }]}>
              <Text style={styles.emojiText}>{recipe.emoji}</Text>
            </View>
          </Pop>
          <View style={styles.heroText}>
            <T variant="title" style={styles.wrap}>
              {text.title}
            </T>
            <T variant="small">
              ⏱ {s.recipeMinutes(recipe.minutes)}
              {recipe.national ? ` · ${s.recipeNational}` : ''}
            </T>
          </View>
        </View>
        <T variant="secondary" style={styles.wrap}>
          {text.intro}
        </T>
        {st && st.cooked > 0 && (
          <T variant="small" style={{ color: Tones[tone].color, fontWeight: '700' }}>
            {s.recipeCookedTimes(st.cooked)}
          </T>
        )}
      </Card>
      <ErrorText error={error ?? save.error ?? cook.error} />

      {!open ? (
        <Card tone="gold">
          <T variant="heading">{s.paywallRecipesTitle}</T>
          <T variant="secondary">{hint.text}</T>
          <Button title={s.goalLimitCta(opensWith(data, recipe.id))} onPress={() => openPaywall('recipes')} />
        </Card>
      ) : (
        <>
          <Card>
            <T variant="label" style={{ color: Tones[tone].color }}>
              {s.recipeIngredients}
            </T>
            {text.ingredients.map((line, i) => (
              <Pressable
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: have.has(i) }}
                onPress={() => toggle(i)}
                style={styles.ingredient}>
                <View style={[styles.box, have.has(i) && { backgroundColor: Tones[tone].color, borderColor: Tones[tone].color }]}>
                  {have.has(i) && <Text style={[styles.tick, { color: Tones[tone].onColor }]}>✓</Text>}
                </View>
                <T style={[styles.wrap, have.has(i) && styles.struck]}>{line}</T>
              </Pressable>
            ))}
          </Card>

          <Card>
            <T variant="label" style={{ color: Tones[tone].color }}>
              {s.recipeSteps}
            </T>
            {text.steps.map((step, i) => (
              <View key={i} style={styles.step}>
                <View style={[styles.number, { backgroundColor: Tones[tone].wash[0], borderColor: Tones[tone].border }]}>
                  <Text style={[styles.numberText, { color: Tones[tone].color }]}>{i + 1}</Text>
                </View>
                <T style={styles.wrap}>{step}</T>
              </View>
            ))}
          </Card>

          <Card tone="pink">
            <T variant="label">👫 {s.recipeTogether}</T>
            <T style={styles.wrap}>{text.together}</T>
          </Card>

          <View style={styles.actions}>
            {burst > 0 && (
              <View style={styles.burst} pointerEvents="none">
                <Burst key={burst} />
              </View>
            )}
            {st?.cookedToday ? (
              <>
                <Card tone="mint">
                  <T variant="heading">{s.recipeCookedToday}</T>
                  <Button
                    title={s.recipeToMemory}
                    onPress={() =>
                      router.push({ pathname: '/memories/new', params: { title: `${recipe.emoji} ${text.title}` } })
                    }
                  />
                  <Button title={s.recipeUncook} variant="ghost" loading={cook.isPending} onPress={() => cook.mutate(false)} />
                </Card>
              </>
            ) : (
              <Button title={s.recipeCook} loading={cook.isPending} onPress={() => cook.mutate(true)} />
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  heroText: { flex: 1, minWidth: 0, gap: Spacing.one },
  wrap: { flexShrink: 1 },
  emoji: { width: 68, height: 68, borderRadius: Radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 38 },
  ingredient: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: 2 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: { fontSize: 14, fontWeight: '900' },
  struck: { textDecorationLine: 'line-through', opacity: 0.55 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  number: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numberText: { fontSize: 14, fontWeight: '800' },
  actions: { gap: Spacing.three },
  burst: { position: 'absolute', left: '50%', top: 26, zIndex: 2 },
});

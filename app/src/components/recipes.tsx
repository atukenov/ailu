import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { RecipeState, RecipeStates } from '@/api/types';
import { Tap, tapFeedback } from '@/components/motion';
import { Card, T } from '@/components/ui';
import { Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { nextPlan, PLAN_NAMES, usePlans } from '@/plans';
import { mealNow, recipeOfTheDay, type Meal, type Recipe, type RecipeText } from '@/recipes';
import { useSession } from '@/session';

export const MEAL_TONE: Record<Meal, Tone> = { breakfast: 'gold', lunch: 'mint', dinner: 'coral' };

export function useRecipeText(recipe: Recipe): RecipeText {
  return useSession().user?.locale === 'kk' ? recipe.kk : recipe.ru;
}

// Whether a recipe is open to the couple. Until the server answers, the free set is assumed; a recipe the
// server doesn't know yet (a newer app) is open on a paid plan only.
export function isOpen(states: RecipeStates | undefined, id: string): boolean {
  const st = states?.items.find((r) => r.id === id);
  if (st) return st.open;
  return states ? states.plan === 'premium' : false;
}

// The plan that opens a locked recipe, for its label: the server says; an older server meant Plus.
export function opensWith(states: RecipeStates | undefined, id: string): string {
  return PLAN_NAMES[states?.items.find((r) => r.id === id)?.opensWith ?? 'plus'];
}

// Under the recipes: how many each meal has open on this plan, and on the next one.
export function useLockedHint(states: RecipeStates | undefined): { text: string; next: string } {
  const s = useStrings();
  const plans = usePlans();
  const plan = states?.plan ?? 'free';
  const next = nextPlan(plan) ?? 'premium';
  const n = states?.freePerMeal ?? plans[plan].recipesPerMeal ?? 0;
  return { text: s.recipeLockedHint(plan, n, PLAN_NAMES[next], plans[next].recipesPerMeal), next: PLAN_NAMES[next] };
}

export function stateOf(states: RecipeStates | undefined, id: string): RecipeState | undefined {
  return states?.items.find((r) => r.id === id);
}

// "Что приготовим?" on Today: one recipe for the meal ahead, the same for both partners that day.
export function RecipeCard({ date }: { date: string }) {
  const states = useQuery({ queryKey: ['recipes'], queryFn: api.recipes });
  const meal = mealNow();
  const recipe = recipeOfTheDay(date, meal, (id) => isOpen(states.data, id));
  if (!states.data || !recipe) return null;
  return <RecipeOfTheDay recipe={recipe} meal={meal} />;
}

function RecipeOfTheDay({ recipe, meal }: { recipe: Recipe; meal: Meal }) {
  const s = useStrings();
  const text = useRecipeText(recipe);
  const tone = MEAL_TONE[meal];
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${s.recipeTodayKicker} ${text.title}`}
      scaleTo={0.97}
      onPress={() => {
        tapFeedback();
        router.push({ pathname: '/recipes/[id]', params: { id: recipe.id } });
      }}>
      <Card tone={tone}>
        <View style={styles.head}>
          <View style={[styles.emoji, { backgroundColor: Tones[tone].wash[0], borderColor: Tones[tone].border }]}>
            <Text style={styles.emojiText}>{recipe.emoji}</Text>
          </View>
          <View style={styles.headText}>
            <T variant="label">{s.recipeTodayKicker}</T>
            <T variant="heading" style={styles.wrap}>
              {text.title}
            </T>
            <T variant="small">
              {s.recipeTodayMeal(s.recipeMeals[meal])} · {s.recipeMinutes(recipe.minutes)}
            </T>
          </View>
        </View>
        <T variant="secondary" style={styles.wrap}>
          {text.intro}
        </T>
        <Pressable
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => {
            tapFeedback();
            router.push('/recipes');
          }}>
          <Text style={[styles.all, { color: Tones[tone].color }]}>{s.recipeTodayAll}</Text>
        </Pressable>
      </Card>
    </Tap>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headText: { flex: 1, minWidth: 0, gap: 2 },
  wrap: { flexShrink: 1 },
  emoji: {
    width: 52,
    height: 52,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  emojiText: { fontSize: 28 },
  all: { fontSize: 15, fontWeight: '700' },
});

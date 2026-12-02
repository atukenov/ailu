import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { RecipeStates } from '@/api/types';
import { Pop, Tap, tapFeedback } from '@/components/motion';
import { isOpen, MEAL_TONE, opensWith, stateOf, useLockedHint, useRecipeText } from '@/components/recipes';
import { Card, Chip, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { mealNow, MEALS, RECIPES, type Meal, type Recipe } from '@/recipes';
import { usePullRefresh } from '@/refresh';
import { openPaywall } from '@/upsells';

type Filter = Meal | 'all' | 'saved';

export default function Recipes() {
  const s = useStrings();
  const [refreshing, refresh] = usePullRefresh();
  const query = useQuery({ queryKey: ['recipes'], queryFn: api.recipes });
  // Opens on the meal ahead, the one Today suggests.
  const [filter, setFilter] = useState<Filter>(() => mealNow());

  const data = query.data;
  const shown = RECIPES.filter((r) =>
    filter === 'all' ? true : filter === 'saved' ? !!stateOf(data, r.id)?.saved : r.meal === filter,
  );
  // Open ones first, so a free couple sees what they can cook before what's in Plus.
  const sorted = [...shown.filter((r) => isOpen(data, r.id)), ...shown.filter((r) => !isOpen(data, r.id))];
  const anyLocked = data && sorted.some((r) => !isOpen(data, r.id));
  const filters: Filter[] = [...MEALS, 'saved', 'all'];
  const hint = useLockedHint(data);
  const label = (f: Filter) => (f === 'all' ? s.recipeAll : f === 'saved' ? s.recipeSaved : s.recipeMeals[f]);

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh(query.refetch())} tintColor={Colors.accent} />}>
      <TopBar title={s.recipes} onBack={() => router.back()} />
      <T variant="secondary">{s.recipesHint}</T>
      <View style={styles.filters}>
        {filters.map((f) => (
          <Chip
            key={f}
            label={label(f)}
            selected={filter === f}
            tone={f === 'saved' ? 'pink' : f === 'all' ? 'lavender' : MEAL_TONE[f]}
            onPress={() => setFilter(f)}
          />
        ))}
      </View>
      <ErrorText error={query.error} />

      {filter === 'saved' && sorted.length === 0 && (
        <Card tone="pink">
          <T variant="secondary">{s.recipeSavedEmpty}</T>
        </Card>
      )}
      {sorted.map((r, i) => (
        <RecipeRow key={r.id} recipe={r} data={data} index={i} />
      ))}
      {anyLocked && data && (
        <Tap accessibilityRole="button" onPress={() => openPaywall('recipes')} scaleTo={0.97}>
          <Card tone="gold">
            <T variant="secondary">{hint.text}</T>
            <Text style={styles.more}>{s.goalLimitCta(hint.next)} ›</Text>
          </Card>
        </Tap>
      )}
    </Screen>
  );
}

function RecipeRow({ recipe, data, index }: { recipe: Recipe; data: RecipeStates | undefined; index: number }) {
  const s = useStrings();
  const text = useRecipeText(recipe);
  const open = isOpen(data, recipe.id);
  const st = stateOf(data, recipe.id);
  const tone = MEAL_TONE[recipe.meal];
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={open ? text.title : `${text.title}, ${s.recipeLocked(opensWith(data, recipe.id))}`}
      scaleTo={0.97}
      onPress={() => {
        tapFeedback();
        if (open) router.push({ pathname: '/recipes/[id]', params: { id: recipe.id } });
        else openPaywall('recipes');
      }}>
      <Card tone={tone} style={open ? undefined : styles.locked}>
        <View style={styles.row}>
          <Pop delay={Math.min(index, 8) * 50}>
            <View style={[styles.icon, { backgroundColor: Tones[tone].wash[0], borderColor: Tones[tone].border }]}>
              <Text style={styles.iconText}>{recipe.emoji}</Text>
            </View>
          </Pop>
          <View style={styles.flex}>
            <T variant="heading" style={styles.wrap}>
              {text.title}
            </T>
            <T variant="small">
              {s.recipeMeals[recipe.meal]} · {s.recipeMinutes(recipe.minutes)}
              {recipe.national ? ` · ${s.recipeNational}` : ''}
            </T>
            {!open && <T variant="small" style={styles.lockText}>{s.recipeLocked(opensWith(data, recipe.id))}</T>}
            {st && st.cooked > 0 && <T variant="small" style={{ color: Tones[tone].color }}>{s.recipeCookedTimes(st.cooked)}</T>}
          </View>
          {open ? (
            st?.saved && <Text style={styles.heart}>♥</Text>
          ) : (
            <Text style={styles.lock}>🔒</Text>
          )}
        </View>
      </Card>
    </Tap>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  wrap: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  icon: { width: 52, height: 52, borderRadius: Radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 28 },
  heart: { fontSize: 22, color: Colors.accent },
  locked: { opacity: 0.6 },
  lock: { fontSize: 20 },
  lockText: { fontWeight: '800', color: Tones.gold.color },
  more: { fontSize: 15, fontWeight: '700', color: Tones.gold.color },
});

import { useQuery } from '@tanstack/react-query';

import { api } from '@/api/client';
import type { Plan, PlanInfo, PlanLimits } from '@/api/types';

// What Free, Plus and Premium each allow. The server's plans table (GET /v1/plans) is the source; this copy
// only shows until it answers, or if it can't. null means no limit.
export const DEFAULT_PLANS: Record<Plan, PlanLimits> = {
  free: {
    photos: 50, storageBytes: 250_000_000, goals: 3, calendarPlans: 10, countdowns: 2, lists: 3, itemsPerList: 200,
    tasksPerDay: 1, historyDays: 90, recipesPerMeal: 3, achievements: 3, loveQuizzes: 1, aiPicksPerMonth: 0,
    personalTasks: false, chess: false, premiumPetExtras: false,
  },
  plus: {
    photos: 150, storageBytes: 750_000_000, goals: 10, calendarPlans: 50, countdowns: 10, lists: 10, itemsPerList: 200,
    tasksPerDay: 3, historyDays: 365, recipesPerMeal: 6, achievements: 12, loveQuizzes: null, aiPicksPerMonth: 0,
    personalTasks: false, chess: false, premiumPetExtras: false,
  },
  premium: {
    photos: 500, storageBytes: 2_500_000_000, goals: null, calendarPlans: null, countdowns: null, lists: null,
    itemsPerList: 200, tasksPerDay: 3, historyDays: null, recipesPerMeal: null, achievements: null, loveQuizzes: null,
    aiPicksPerMonth: 30, personalTasks: true, chess: true, premiumPetExtras: true,
  },
};

export const PLAN_ORDER: Plan[] = ['free', 'plus', 'premium'];

function toTable(list: PlanInfo[] | undefined): Record<Plan, PlanLimits> {
  if (!list) return DEFAULT_PLANS;
  const table = { ...DEFAULT_PLANS };
  for (const p of list) table[p.plan] = { ...DEFAULT_PLANS[p.plan], ...p.limits };
  return table;
}

// The plans table. It is the same for everyone and changes rarely, so it is kept for a day.
export function usePlans(): Record<Plan, PlanLimits> {
  const { data } = useQuery({ queryKey: ['plans'], queryFn: api.plans, staleTime: 24 * 60 * 60 * 1000 });
  return toTable(data);
}

// The plan above this one, if there is one.
export function nextPlan(plan: Plan | undefined): 'plus' | 'premium' | null {
  return plan === 'plus' ? 'premium' : plan === 'premium' ? null : 'plus';
}

export const PLAN_NAMES: Record<Plan, string> = { free: 'Free', plus: 'Plus', premium: 'Premium' };

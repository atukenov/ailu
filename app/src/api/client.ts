import { tokens } from './tokens';
import type {
  RecipeState,
  RecipeStates,
  Achievement,
  AchievementList,
  Ai,
  AiBudget,
  AiItem,
  AiKind,
  AiPick,
  Billing,
  PlanInfo,
  BookOrder,
  BookOrderInput,
  BookYears,
  Couple,
  TogetherKind,
  TogetherState,
  Gender,
  DailyQuestion,
  DailyTask,
  CalendarPlan,
  ChessColorChoice,
  ChessGame,
  ChessState,
  CalendarRange,
  Countdown,
  CountdownInput,
  CountdownList,
  PlanInput,
  Goal,
  ListKind,
  SharedList,
  SharedLists,
  ListAssignee,
  GoalInput,
  GoalList,
  Invitation,
  LoveLanguage,
  LoveQuiz,
  Memory,
  MemoryInput,
  MemoryPage,
  Mood,
  PastCouple,
  MoodLevel,
  Phase,
  PhotoBook,
  PingKind,
  PingState,
  ProposalState,
  Problem,
  Redeemed,
  Storage,
  PetKind,
  PetOutfit,
  PetWardrobe,
  Streak,
  TimelinePage,
  Today,
  TokenPair,
  User,
  WidgetSummary,
  YearPhotos,
  YearStory,
} from './types';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5210';

export class ApiError extends Error {
  constructor(public readonly problem: Problem) {
    super(problem.detail ?? `HTTP ${problem.status}`);
  }
  get code() {
    return this.problem.code;
  }
}

// Called when the session can no longer be refreshed, so the app can return to sign-in.
let onSignedOut: () => void = () => {};
export function setSignedOutHandler(handler: () => void) {
  onSignedOut = handler;
}

// Both partners' screens poll the same couple, so several requests can hit an expired token at
// once. They share one refresh call; the refresh token only works once.
let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  const { refresh: refreshToken } = await tokens.get();
  if (!refreshToken) return false;
  const res = await fetch(`${API_URL}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return false;
  const pair = (await res.json()) as TokenPair;
  await tokens.set(pair.accessToken, pair.refreshToken);
  return true;
}

async function send(method: string, path: string, body: unknown, retry: boolean): Promise<Response> {
  const { access } = await tokens.get();
  // A form (a photo upload) sets its own multipart content type, boundary included.
  const form = body instanceof FormData;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && !form && { 'Content-Type': 'application/json' }),
      ...(access && { Authorization: `Bearer ${access}` }),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });

  if (res.status === 401 && retry && access) {
    refreshing ??= refresh().finally(() => (refreshing = null));
    if (await refreshing) return send(method, path, body, false);
    await tokens.clear();
    onSignedOut();
  }
  return res;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await send(method, path, body, true);
  } catch {
    throw new ApiError({ status: 0, code: 'offline' });
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError({ status: res.status, ...json });
  return json as T;
}

// assignee "anyone" hands a chore back to either partner.
export type ListItemInput = { title?: string; note?: string; quantity?: string; assignee?: ListAssignee | 'anyone' };

export const api = {
  requestCode: (phone: string) => request<{ phone: string; expiresInSeconds: number }>('POST', '/v1/auth/phone/request', { phone }),
  verifyCode: (phone: string, code: string) => request<TokenPair>('POST', '/v1/auth/phone/verify', { phone, code }),
  me: () => request<User>('GET', '/v1/me'),
  registerDevice: (pushToken: string, platform: 'ios' | 'android') =>
    request<void>('PUT', '/v1/me/devices', { pushToken, platform }),
  unregisterDevice: (pushToken: string, platform: 'ios' | 'android') =>
    request<void>('POST', '/v1/me/devices/unregister', { pushToken, platform }),
  deleteAccount: () => request<void>('DELETE', '/v1/me'),
  updateMe: (
    patch: Partial<Pick<User, 'name' | 'locale' | 'timeZone'>> & { avatarEmoji?: string; birthDate?: string; gender?: Gender; married?: boolean; pingPush?: boolean },
  ) => request<User>('PATCH', '/v1/me', patch),
  proposal: () => request<ProposalState>('GET', '/v1/couple/proposal'),
  propose: (message: string) => request<ProposalState>('POST', '/v1/couple/proposal', { message }),
  answerProposal: (id: string, yes: boolean) => request<ProposalState>('POST', `/v1/couple/proposal/${id}/answer`, { yes }),
  withdrawProposal: (id: string) => request<ProposalState>('DELETE', `/v1/couple/proposal/${id}`),
  pings: () => request<PingState>('GET', '/v1/couple/pings'),
  sendPing: (kind: PingKind) => request<PingState>('POST', '/v1/couple/pings', { kind }),
  pingsSeen: () => request<PingState>('POST', '/v1/couple/pings/seen'),
  chess: () => request<ChessState>('GET', '/v1/couple/chess'),
  chessStart: (color: ChessColorChoice) => request<ChessGame>('POST', '/v1/couple/chess/games', { color }),
  // ply: how many moves the board showed, so a move on a stale board is refused.
  chessMove: (id: string, move: string, ply: number) =>
    request<ChessState>('POST', `/v1/couple/chess/games/${id}/moves`, { move, ply }),
  chessResign: (id: string) => request<ChessState>('POST', `/v1/couple/chess/games/${id}/resign`),
  chessOfferDraw: (id: string) => request<ChessState>('POST', `/v1/couple/chess/games/${id}/draw`),
  chessAnswerDraw: (id: string, accept: boolean) =>
    request<ChessState>('POST', `/v1/couple/chess/games/${id}/draw/${accept ? 'accept' : 'decline'}`),

  couple: async (): Promise<Couple | null> => {
    try {
      return await request<Couple>('GET', '/v1/couple');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'no_couple') return null;
      throw e;
    }
  },
  invite: (phone: string) => request<Invitation>('POST', '/v1/couple/invitations', { phone }),
  acceptInvitation: (code: string) => request<Couple>('POST', `/v1/couple/invitations/${encodeURIComponent(code)}/accept`),
  endCouple: () => request<void>('DELETE', '/v1/couple'),
  together: () => request<TogetherState>('GET', '/v1/couple/together'),
  setTogether: (date: string | null, kind: TogetherKind | null) =>
    request<TogetherState>('PUT', '/v1/couple/together', { date, kind }),
  acceptTogether: () => request<TogetherState>('POST', '/v1/couple/together/accept'),

  today: () => request<Today>('GET', '/v1/couple/today'),
  phase: () => request<Phase>('GET', '/v1/couple/phase'),
  widget: () => request<WidgetSummary>('GET', '/v1/couple/widget'),
  acceptTask: (id: string) => request<DailyTask>('POST', `/v1/couple/tasks/${id}/accept`),
  completeTask: (id: string) => request<DailyTask>('POST', `/v1/couple/tasks/${id}/complete`),
  moreTask: () => request<DailyTask>('POST', '/v1/couple/tasks/more'),
  answer: (id: string, text: string) => request<DailyQuestion>('POST', `/v1/couple/questions/${id}/answer`, { text }),
  restoreStreak: () => request<Streak>('POST', '/v1/couple/streak/restore'),
  claimRestoreApple: (transactionId: string) => request<Streak>('POST', '/v1/couple/streak/restores/apple', { transactionId }),
  claimRestoreGoogle: (purchaseToken: string) => request<Streak>('POST', '/v1/couple/streak/restores/google', { purchaseToken }),
  setPet: (kind: PetKind, name: string | null) => request<Streak>('PUT', '/v1/couple/pet', { kind, name }),
  petWardrobe: () => request<PetWardrobe>('GET', '/v1/couple/pet/extras'),
  dressPet: (outfit: PetOutfit) => request<PetWardrobe>('PUT', '/v1/couple/pet/extras', outfit),

  memories: (cursor?: string | null) =>
    request<MemoryPage>('GET', `/v1/couple/memories${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  memory: (id: string) => request<Memory>('GET', `/v1/couple/memories/${id}`),
  createMemory: (input: MemoryInput) => request<Memory>('POST', '/v1/couple/memories', input),
  updateMemory: (id: string, input: Partial<MemoryInput>) => request<Memory>('PATCH', `/v1/couple/memories/${id}`, input),
  deleteMemory: (id: string) => request<void>('DELETE', `/v1/couple/memories/${id}`),
  addPhoto: (id: string, form: FormData) => request<Memory>('POST', `/v1/couple/memories/${id}/photos`, form),
  react: (id: string, on: boolean) => request<Memory>(on ? 'PUT' : 'DELETE', `/v1/couple/memories/${id}/reaction`),
  favorite: (id: string, on: boolean) => request<Memory>(on ? 'PUT' : 'DELETE', `/v1/couple/memories/${id}/favorite`),
  storage: () => request<Storage>('GET', '/v1/couple/storage'),
  archive: () => request<PastCouple[]>('GET', '/v1/archive'),
  archiveMemories: (coupleId: string, cursor?: string | null) =>
    request<MemoryPage>('GET', `/v1/archive/${coupleId}/memories${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  archiveMemory: (coupleId: string, id: string) => request<Memory>('GET', `/v1/archive/${coupleId}/memories/${id}`),
  deleteArchiveMemory: (coupleId: string, id: string) => request<void>('DELETE', `/v1/archive/${coupleId}/memories/${id}`),
  timeline: (cursor?: string | null) =>
    request<TimelinePage>('GET', `/v1/couple/timeline${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),

  mood: () => request<Mood>('GET', '/v1/couple/mood'),
  // A note left out keeps the one already there; an empty string removes it.
  setMood: (mood: MoodLevel, note?: string) => request<Mood>('PUT', '/v1/couple/mood', { mood, note }),
  shareMoodNote: (on: boolean) => request<Mood>(on ? 'PUT' : 'DELETE', '/v1/couple/mood/note-shared'),
  giveMoodConsent: () => request<void>('PUT', '/v1/me/mood-consent'),
  withdrawMoodConsent: () => request<void>('DELETE', '/v1/me/mood-consent'),

  countdowns: () => request<CountdownList>('GET', '/v1/couple/countdowns'),
  createCountdown: (input: CountdownInput) => request<Countdown>('POST', '/v1/couple/countdowns', input),
  updateCountdown: (id: string, input: Partial<CountdownInput>) => request<Countdown>('PATCH', `/v1/couple/countdowns/${id}`, input),
  deleteCountdown: (id: string) => request<CountdownList>('DELETE', `/v1/couple/countdowns/${id}`),
  calendar: (from: string, to: string) => request<CalendarRange>('GET', `/v1/couple/calendar?from=${from}&to=${to}`),
  createPlan: (input: PlanInput) => request<CalendarPlan>('POST', '/v1/couple/calendar/plans', input),
  updatePlan: (id: string, input: Partial<PlanInput>) => request<CalendarPlan>('PATCH', `/v1/couple/calendar/plans/${id}`, input),
  deletePlan: (id: string) => request<void>('DELETE', `/v1/couple/calendar/plans/${id}`),
  goals: () => request<GoalList>('GET', '/v1/couple/goals'),
  goal: (id: string) => request<Goal>('GET', `/v1/couple/goals/${id}`),
  createGoal: (input: GoalInput) => request<Goal>('POST', '/v1/couple/goals', input),
  updateGoal: (id: string, input: Partial<Omit<GoalInput, 'steps'>>) => request<Goal>('PATCH', `/v1/couple/goals/${id}`, input),
  joinGoal: (id: string) => request<Goal>('POST', `/v1/couple/goals/${id}/join`),
  // Returns the goal while it waits for the partner's word, nothing once it is gone.
  removeGoal: (id: string) => request<Goal | undefined>('DELETE', `/v1/couple/goals/${id}`),
  keepGoal: (id: string) => request<Goal>('POST', `/v1/couple/goals/${id}/keep`),
  addStep: (id: string, title: string) => request<Goal>('POST', `/v1/couple/goals/${id}/steps`, { title }),
  deleteStep: (id: string, stepId: string) => request<Goal>('DELETE', `/v1/couple/goals/${id}/steps/${stepId}`),
  // Every step of the goal, once each, in the new order.
  reorderSteps: (id: string, stepIds: string[]) => request<Goal>('PUT', `/v1/couple/goals/${id}/steps/order`, { stepIds }),
  markStep: (id: string, stepId: string, on: boolean) =>
    request<Goal>(on ? 'POST' : 'DELETE', `/v1/couple/goals/${id}/steps/${stepId}/done`),

  lists: () => request<SharedLists>('GET', '/v1/couple/lists'),
  // Opening a list marks what the partner added as seen.
  list: (id: string) => request<SharedList>('GET', `/v1/couple/lists/${id}`),
  createList: (input: { kind: ListKind; title?: string; emoji?: string }) => request<SharedList>('POST', '/v1/couple/lists', input),
  // An empty title brings back a ready-made list's own name.
  updateList: (id: string, input: { title?: string; emoji?: string }) => request<SharedList>('PATCH', `/v1/couple/lists/${id}`, input),
  removeList: (id: string) => request<void>('DELETE', `/v1/couple/lists/${id}`),
  addListItem: (id: string, input: ListItemInput) => request<SharedList>('POST', `/v1/couple/lists/${id}/items`, input),
  editListItem: (id: string, itemId: string, input: Partial<ListItemInput>) =>
    request<SharedList>('PATCH', `/v1/couple/lists/${id}/items/${itemId}`, input),
  deleteListItem: (id: string, itemId: string) => request<SharedList>('DELETE', `/v1/couple/lists/${id}/items/${itemId}`),
  // Takes every ticked item off the list (not on gift lists).
  clearListDone: (id: string) => request<SharedList>('DELETE', `/v1/couple/lists/${id}/items/done`),
  tickListItem: (id: string, itemId: string, on: boolean) =>
    request<SharedList>(on ? 'POST' : 'DELETE', `/v1/couple/lists/${id}/items/${itemId}/done`),

  recipes: () => request<RecipeStates>('GET', '/v1/couple/recipes'),
  saveRecipe: (id: string, on: boolean) => request<RecipeState>(on ? 'POST' : 'DELETE', `/v1/couple/recipes/${id}/saved`),
  // One mark a day per recipe; off takes back today's mark.
  cookRecipe: (id: string, on: boolean) => request<RecipeState>(on ? 'POST' : 'DELETE', `/v1/couple/recipes/${id}/cooked`),

  loveQuiz: () => request<LoveQuiz>('GET', '/v1/couple/love-quiz'),
  // One language per question, in question order.
  answerLoveQuiz: (answers: LoveLanguage[]) => request<LoveQuiz>('POST', '/v1/couple/love-quiz/answers', { answers }),
  achievements: () => request<AchievementList>('GET', '/v1/couple/achievements'),
  achievement: (slug: string) => request<Achievement>('GET', `/v1/couple/achievements/${slug}`),
  // The first partner's mark asks the other to confirm; the other's mark earns it. HappenedOn is yyyy-MM-dd.
  markAchievement: (slug: string, input: { happenedOn?: string; memoryId?: string } = {}) =>
    request<Achievement>('POST', `/v1/couple/achievements/${slug}/done`, input),
  unmarkAchievement: (slug: string) => request<Achievement>('DELETE', `/v1/couple/achievements/${slug}/done`),

  photoBookYears: () => request<BookYears>('GET', '/v1/couple/photo-books'),
  photoBook: async (year: number): Promise<PhotoBook | null> => {
    try {
      return await request<PhotoBook>('GET', `/v1/couple/photo-books/${year}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'photo_book_not_found') return null;
      throw e;
    }
  },
  // Lays the book out from the year's memories; on an existing book this replaces every spread.
  buildPhotoBook: (year: number) => request<PhotoBook>('POST', `/v1/couple/photo-books/${year}`),
  updateBookCover: (year: number, input: { title?: string; subtitle?: string; coverPhotoId?: string }) =>
    request<PhotoBook>('PATCH', `/v1/couple/photo-books/${year}`, input),
  bookPhotos: (year: number) => request<YearPhotos>('GET', `/v1/couple/photo-books/${year}/photos`),
  // One photo id (or null for an empty box) per box of the layout.
  updateSpread: (year: number, position: number, input: { layout: string; photoIds: (string | null)[]; title: string; text: string }) =>
    request<PhotoBook>('PUT', `/v1/couple/photo-books/${year}/spreads/${position}`, input),
  moveSpread: (year: number, position: number, to: number) =>
    request<PhotoBook>('POST', `/v1/couple/photo-books/${year}/spreads/${position}/move`, { to }),
  orderBook: (year: number, input: BookOrderInput) => request<BookOrder>('POST', `/v1/couple/photo-books/${year}/orders`, input),
  cancelOrder: (id: string) => request<BookOrder>('DELETE', `/v1/couple/photo-books/orders/${id}`),
  ai: () => request<Ai>('GET', '/v1/couple/ai'),
  // Budget applies to dates and evenings at home; the wish goes to the model as is.
  aiPick: (kind: AiKind, budget?: AiBudget, wish?: string) => request<AiPick>('POST', '/v1/couple/ai/picks', { kind, budget, wish }),
  saveIdea: (id: string, on: boolean) => request<AiItem>(on ? 'PUT' : 'DELETE', `/v1/couple/ai/items/${id}/saved`),

  billing: () => request<Billing>('GET', '/v1/billing'),
  plans: () => request<PlanInfo[]>('GET', '/v1/plans'),
  claimApple: (transactionId: string) => request<Billing>('POST', '/v1/billing/apple', { transactionId }),
  claimGoogle: (purchaseToken: string) => request<Billing>('POST', '/v1/billing/google', { purchaseToken }),
  startTrial: () => request<Billing>('POST', '/v1/billing/trial'),

  yearStory: (year?: number) => request<YearStory>('GET', `/v1/couple/year-story${year ? `?year=${year}` : ''}`),
  orderStoryApple: (year: number, transactionId: string) =>
    request<YearStory>('POST', `/v1/couple/year-story/${year}/apple`, { transactionId }),
  orderStoryGoogle: (year: number, purchaseToken: string) =>
    request<YearStory>('POST', `/v1/couple/year-story/${year}/google`, { purchaseToken }),
  // A gift code or a promo code; the plan is the couple's, like a subscription.
  redeem: (code: string) => request<Redeemed>('POST', '/v1/billing/redeem', { code }),
};

// Photo URLs from the API are signed paths; they work without the token, so any image view can load them.
export const photoUrl = (path: string) => `${API_URL}${path}`;

// Links the API hands out (the book's PDF preview, a payment page) are either full URLs or paths on the API.
export const apiLink = (link: string) => (link.startsWith('/') ? `${API_URL}${link}` : link);

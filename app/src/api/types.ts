// Mirrors the DTOs in backend/src/Ailu.Api. Keep the two in step when either side changes.

export type User = {
  id: string;
  phone: string;
  name: string | null;
  locale: 'kk' | 'ru' | 'en';
  timeZone: string;
  // One emoji on the person's avatar, or null.
  avatarEmoji: string | null;
  // Asked once after the name. Null until answered. birthDate is yyyy-MM-dd.
  birthDate?: string | null;
  gender?: Gender | null;
  married?: boolean | null;
  // Whether the partner's pings arrive as pushes. Off still shows them in the app.
  pingPush?: boolean;
};

export type Gender = 'male' | 'female';

// The questions after the name are answered once all three are set.
export const profileDone = (u: User | null | undefined) => !!u?.birthDate && !!u.gender && u.married != null;

export type TokenPair = {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  user: User;
};

export type Partner = { id: string; name: string | null; avatarEmoji?: string | null; gender?: Gender | null };

export type Couple = {
  id: string;
  startedAt: string;
  status: 'Active' | 'Paused' | 'Ended';
  // Counted from togetherSince: the day both partners agreed their story began, or the day they paired.
  daysTogether: number;
  partner: Partner | null;
  togetherSince: string;
  // This person has answered "since when are you together?"; until then the app asks once after pairing.
  togetherAsked: boolean;
};

export type TogetherKind = 'first_date' | 'official';

// One partner's answer. date null: count from the day you joined Ailu.
export type TogetherAnswer = { date: string | null; kind: TogetherKind | null };

export type TogetherNext = { count: number; date: string; daysLeft: number };

// since is day 1 (agreed, or the day they paired while not agreed); days counts it as day 1. mine and
// partner are null until that partner answered; nextMilestone is the next round day count, if any is left.
export type TogetherState = {
  since: string;
  kind: TogetherKind | null;
  agreed: boolean;
  joinedOn: string;
  days: number;
  asked: boolean;
  mine: TogetherAnswer | null;
  partner: TogetherAnswer | null;
  nextMilestone: TogetherNext | null;
  nextAnniversary: TogetherNext;
};

export type Invitation = { id: string; phone: string; expiresAt: string };

export type Phase = {
  cycle: number;
  index: number;
  slug: string;
  name: string;
  moon: string;
  earned: number;
  balance: number;
  phaseStart: number;
  nextAt: number | null;
  nextName: string | null;
  fill: number;
};

export type TaskState =
  | 'offered'
  | 'waiting_for_partner'
  | 'accepted'
  | 'waiting_for_confirmation'
  | 'confirm_needed'
  | 'done';

export type DailyTask = {
  id: string;
  date: string;
  slug: string;
  category: string;
  title: string;
  body: string;
  costKzt: number;
  durationMin: number;
  state: TaskState;
  acceptedByMe: boolean;
  acceptedByPartner: boolean;
  completedAt: string | null;
  confirmedAt: string | null;
  // A task AI wrote for this couple: Premium's extra tasks.
  personal: boolean;
};

export type DailyQuestion = {
  id: string;
  date: string;
  text: string;
  myAnswer: string | null;
  partnerAnswered: boolean;
  partnerAnswer: string | null;
  revealedAt: string | null;
};

// Offered when missed days broke the streak. One restore brings back one missed day: three a month are
// free, past those the couple buys restores in the store. `toBuy` is how many are still missing.
export type StreakRestore = {
  days: number;
  missedDays: number;
  freeLeft: number;
  freePerMonth: number;
  bought: number;
  toBuy: number;
  priceKzt: number;
  appleProductId: string;
  googleProductId: string;
};

export type PetKind = 'foal' | 'camel' | 'leopard';
// happy: both did something today; waiting: alive, today not counted yet; sad: broken but restorable;
// revived: restored today; asleep: no streak to grow on.
export type PetMood = 'happy' | 'waiting' | 'sad' | 'revived' | 'asleep';

// The couple's pet, grown by the streak. Stage 0..4: newborn, baby, young, grown, legend.
// `wears` is what the couple dressed it in; `extras` counts the extras won so far.
export type Pet = {
  kind: PetKind;
  name: string | null;
  stage: number;
  mood: PetMood;
  days: number;
  nextStageAt: number | null;
  wears: PetOutfit;
  extras: number;
};

// Things the pet can wear: won at streak milestones (and kept after a break), or with Premium.
export type PetSlot = 'head' | 'neck' | 'face';
export type PetExtraId =
  | 'tubeteika'
  | 'flowers'
  | 'bell'
  | 'glasses'
  | 'kalpak'
  | 'tumar'
  | 'crown'
  | 'saukele'
  | 'bow'
  | 'sunglasses';
export type PetOutfit = { head: PetExtraId | null; neck: PetExtraId | null; face: PetExtraId | null };
export type PetExtra = { id: PetExtraId; slot: PetSlot; unlockAt: number | null; premium: boolean; unlocked: boolean };
export type PetWardrobe = { bestDays: number; plan: 'free' | 'plus' | 'premium'; wears: PetOutfit; items: PetExtra[] };

// meToday / partnerToday: whether this person, and their partner, did something shared today. Today counts
// toward the streak once both have; then lastDay is today.
export type Streak = {
  days: number;
  lastDay: string | null;
  restore: StreakRestore | null;
  pet: Pet | null;
  meToday?: boolean;
  partnerToday?: boolean;
};

// `task` is the task of the day; `moreTasks` are the ones a paid couple asked for after it, and
// `tasksPerDay` is how many the plan allows, the task of the day included.
export type Today = {
  date: string;
  task: DailyTask;
  moreTasks: DailyTask[];
  tasksPerDay: number;
  question: DailyQuestion;
  streak: Streak;
  phase: Phase;
};

// What the home-screen widget shows, from GET /v1/couple/widget.
export type WidgetSummary = {
  date: string;
  nextDayAt: string;
  daysTogether: number;
  partnerName: string | null;
  plan: Plan;
  streak: number;
  streakTomorrow: number;
  nurBalance: number;
  nurEarned: number;
  phaseIndex: number;
  phaseFill: number;
  nextPhaseAt: number | null;
  task: { title: string; state: TaskState; done: number; perDay: number };
  question: { answered: boolean; partnerAnswered: boolean; revealed: boolean };
  // The nearest countdown still ahead; daysLeft counts from date.
  countdown: { title: string; kind: CountdownKind; nextDate: string; daysLeft: number } | null;
};

export type Photo = { id: string; width: number; height: number; thumb: string; screen: string; full: string };

export type Memory = {
  id: string;
  title: string;
  text: string | null;
  place: string | null;
  happenedOn: string;
  author: { id: string; name: string | null };
  mine: boolean;
  favorite: boolean;
  reactedByMe: boolean;
  reactedByPartner: boolean;
  coupleTaskId: string | null;
  createdAt: string;
  photos: Photo[];
};

export type MemoryInput = {
  title: string;
  text?: string | null;
  place?: string | null;
  happenedOn?: string;
  coupleTaskId?: string | null;
};

export type MemoryPage = { items: Memory[]; nextCursor: string | null };

// A couple that ended; its memories stay readable for both (privacy doc).
export type PastCouple = {
  id: string;
  partner: Partner | null;
  startedAt: string;
  endedAt: string;
  memories: number;
  partnerPhotosUntil: string;
};

export type Storage = {
  plan: 'free' | 'plus' | 'premium';
  photos: number;
  photoLimit: number | null;
  usedBytes: number;
  quotaBytes: number;
};

export type MoodLevel = 'hard' | 'tired' | 'even' | 'good' | 'great';

export type MyMood = { mood: MoodLevel; note: string | null; noteShared: boolean; markedAt: string };

// The partner's note is only sent once they have shared it.
export type PartnerMood = { mood: MoodLevel; markedAt: string; note: string | null };

export type MoodDay = { date: string; mine: MyMood | null; partner: PartnerMood | null };

// `days` runs oldest first and ends with today.
export type Mood = { date: string; consented: boolean; days: MoodDay[] };

// RFC 9457 problem details, with the API's stable `code`.
export type Problem = {
  status: number;
  code?: string;
  detail?: string;
  errors?: Record<string, string[]>;
};

export type GoalCategory = 'travel' | 'home' | 'health' | 'money' | 'together';
export type GoalState = 'proposed' | 'join_needed' | 'active' | 'done';
export type StepState = 'open' | 'waiting_for_partner' | 'confirm_needed' | 'done';

export type GoalStep = { id: string; title: string; state: StepState; closedAt: string | null };

export type Goal = {
  id: string;
  title: string;
  category: GoalCategory;
  targetMonth: string | null; // yyyy-MM
  weeklyReminder: boolean;
  state: GoalState;
  progress: number;
  stepsDone: number;
  stepsTotal: number;
  createdByMe: boolean;
  removalRequestedByMe: boolean;
  removalRequestedByPartner: boolean;
  createdAt: string;
  completedAt: string | null;
  steps: GoalStep[];
};

// `total` counts every goal the couple keeps, finished ones too: the plan's limit counts the same.
export type GoalList = {
  items: Goal[];
  plan: Plan;
  limit: number | null;
  unfinished: number;
  total: number;
  canCreate: boolean;
};

// On update a missing field stays as is; targetMonth '' removes the deadline.
export type GoalInput = {
  title: string;
  category: GoalCategory;
  targetMonth: string;
  weeklyReminder: boolean;
  steps: string[];
};

export type ListKind = 'movies' | 'places' | 'gifts' | 'custom' | 'shopping' | 'home';
// Whose chore an item on a home list is; null means either partner.
export type ListAssignee = 'me' | 'partner';
// reserved: a gift wish the reader ticked for the partner; the partner still sees it open.
export type ListItemState = 'open' | 'done' | 'reserved';

export type ListItem = {
  id: string;
  title: string;
  note: string | null;
  // How much to buy, on a shopping list ("2 л").
  quantity: string | null;
  assignee: ListAssignee | null;
  state: ListItemState;
  addedByMe: boolean;
  doneByMe: boolean;
  // The partner added or ticked it since the reader last opened the list.
  isNew: boolean;
  createdAt: string;
  doneAt: string | null;
};

// A ready-made list has no title of its own: the app shows its name in the reader's language.
export type SharedListSummary = {
  id: string;
  kind: ListKind;
  title: string | null;
  emoji: string;
  createdByMe: boolean;
  open: number;
  done: number;
  new: number;
  createdAt: string;
};

export type SharedList = Omit<SharedListSummary, 'new'> & { itemLimit: number; items: ListItem[] };

export type SharedLists = { items: SharedListSummary[]; plan: Plan; limit: number | null; total: number; canCreate: boolean };

// Recipes to cook together. The texts are in src/recipes.ts; the server keeps which ones are open, saved
// and cooked. lastCookedOn is yyyy-MM-dd; cookedToday lets the app take back a mistaken tap.
export type RecipeState = {
  id: string;
  meal: 'breakfast' | 'lunch' | 'dinner';
  open: boolean;
  saved: boolean;
  savedByMe: boolean;
  cooked: number;
  lastCookedOn: string | null;
  cookedToday: boolean;
  // The cheapest plan that opens it, for the lock label. Older servers leave it out.
  opensWith?: Plan;
};
// freePerMeal: recipes open in each meal on the couple's plan, null without a limit. nextPlan opens more.
export type RecipeStates = { plan: Plan; freePerMeal: number | null; nextPlan?: Plan | null; items: RecipeState[] };

export type LoveLanguage = 'words' | 'time' | 'gifts' | 'service' | 'touch';

// Options are languages in the order to show them; the texts are in the app's strings.
export type LoveQuizQuestion = { id: number; options: LoveLanguage[] };
// 0–100 per language; top holds every language on a tie.
export type LoveQuizScores = { scores: Record<LoveLanguage, number>; top: LoveLanguage[] };

export type LoveQuiz = {
  // Whether this person can answer now: Free couples finish one round, paid ones any number. A round the
  // partner started can always be finished. A result taken earlier stays visible.
  available: boolean;
  nur: number;
  questions: LoveQuizQuestion[];
  // The round waiting for answers; the partner's picks stay on the server until both have answered.
  round: { myAnswered: boolean; partnerAnswered: boolean } | null;
  // The latest round both finished. partner is null if their side is gone (a deleted account).
  result: { completedAt: string; me: LoveQuizScores | null; partner: LoveQuizScores | null; nurAwarded: number } | null;
};

export type TimelineKind =
  | 'start'
  | 'joined'
  | 'days_together'
  | 'anniversary'
  | 'phase'
  | 'first_task'
  | 'first_answers'
  | 'memory'
  | 'goal_done'
  | 'achievement';

// One moment in the couple's history. The app writes the words from `kind`; titles are the couple's own,
// except an achievement's, which comes from the library in the person's language.
export type TimelineEvent = {
  id: string;
  kind: TimelineKind;
  date: string;
  at: string;
  days: number | null;
  years: number | null;
  cycle: number | null;
  phase: number | null;
  memoryId: string | null;
  goalId: string | null;
  title: string | null;
  place: string | null;
  thumb: string | null;
  photos: number | null;
  slug: string | null;
  icon: string | null;
};

// Newest first. On a plan with a history limit (Free 90 days, Plus a year) `hidden` counts the older moments
// and `freeDays` is how far back this plan sees; both are null without a limit. The couple's start is always
// the last item.
export type TimelinePage = {
  summary: { daysTogether: number; memories: number; goalsDone: number; nurEarned: number };
  items: TimelineEvent[];
  nextCursor: string | null;
  hidden: number | null;
  freeDays: number | null;
};

export type Plan = 'free' | 'plus' | 'premium';

// What one plan allows, from GET /v1/plans (the server's plans table). null means no limit.
export type PlanLimits = {
  photos: number;
  storageBytes: number;
  goals: number | null;
  calendarPlans: number | null;
  countdowns: number | null;
  lists: number | null;
  itemsPerList: number;
  tasksPerDay: number;
  historyDays: number | null;
  recipesPerMeal: number | null;
  achievements: number | null;
  loveQuizzes: number | null;
  aiPicksPerMonth: number;
  personalTasks: boolean;
  chess: boolean;
  premiumPetExtras: boolean;
};
export type PlanInfo = { plan: Plan; limits: PlanLimits };

export type AchievementCategory = 'firsts' | 'events' | 'travel';
export type AchievementState = 'locked' | 'open' | 'waiting_for_partner' | 'confirm_needed' | 'earned';

// Title and body come from the server in the caller's language.
export type Achievement = {
  slug: string;
  category: AchievementCategory;
  tier: Plan;
  icon: string;
  title: string;
  body: string;
  state: AchievementState;
  happenedOn: string | null;
  memoryId: string | null;
  earnedAt: string | null;
  nur: number;
};

export type AchievementList = { items: Achievement[]; earned: number; total: number; plan: Plan };

export type BillingProduct = {
  id: string;
  tier: Exclude<Plan, 'free'>;
  period: 'month' | 'year';
  // A placeholder until the store answers with its own localized price.
  priceKzt: number;
  appleProductId: string;
  googleProductId: string;
  googleBasePlanId: string;
};

export type Billing = {
  plan: Plan;
  subscription: {
    tier: Exclude<Plan, 'free'>;
    provider: 'apple' | 'google' | 'trial' | 'gift' | 'promo';
    status: 'active' | 'grace';
    periodEnd: string;
    autoRenew: boolean;
    paidByMe: boolean;
    // The date to show as the next charge: periodEnd, except that store test purchases (TestFlight) renew
    // daily, so for them the server gives the next real monthly or yearly date.
    nextPaymentAt: string;
  } | null;
  trialAvailable: boolean;
  trialDays: number;
  products: BillingProduct[];
};

// ---- Photo book of the year ----

// A box as fractions of a spread (two facing pages, twice as wide as tall) or of the cover page. The server
// prints from the same boxes, so the preview here is what gets printed.
export type Box = { x: number; y: number; w: number; h: number };
export type SpreadLayout = 'full' | 'photo_text' | 'pair' | 'trio' | 'quad';
export type BookPhoto = { id: string; width: number; height: number; thumb: string; screen: string };

export type BookYear = { year: number; memories: number; photos: number; hasBook: boolean };
export type BookYears = { years: BookYear[]; priceKzt: number; spreads: number };

// story is where the memory's words go (the photo-and-words layout); caption the one line the others carry.
export type Spread = {
  position: number;
  layout: SpreadLayout;
  slots: { box: Box; photo: BookPhoto | null }[];
  story: Box | null;
  caption: Box | null;
  memoryId: string | null;
  title: string | null;
  text: string | null;
  date: string | null;
  empty: number;
};

export type BookOrderStatus = 'awaiting_payment' | 'paid' | 'printing' | 'shipped' | 'delivered' | 'cancelled';

export type BookOrder = {
  id: string;
  year: number;
  status: BookOrderStatus;
  priceKzt: number;
  mine: boolean;
  recipientName: string | null;
  phone: string | null;
  city: string | null;
  address: string | null;
  comment: string | null;
  trackingNumber: string | null;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
};

// empty counts boxes still without a photo (the cover's too); the book can be ordered at 0. locked: an
// order waits for payment, so nothing changes until it is paid or cancelled.
export type PhotoBook = {
  id: string;
  year: number;
  cover: { title: string; subtitle: string | null; photo: BookPhoto | null; photoBox: Box; titleBox: Box; subtitleBox: Box };
  spreads: Spread[];
  empty: number;
  locked: boolean;
  previewUrl: string;
  priceKzt: number;
  orders: BookOrder[];
  layouts: { layout: SpreadLayout; slots: Box[]; story: Box | null }[];
};

export type YearPhotos = {
  memories: { memoryId: string; title: string; happenedOn: string; photos: BookPhoto[] }[];
  used: string[];
};

export type BookOrderInput = { recipientName: string; phone: string; city: string; address: string; comment?: string };

export type StorySlideKind =
  | 'intro'
  | 'memory'
  | 'start'
  | 'days_together'
  | 'anniversary'
  | 'goal_done'
  | 'achievement'
  | 'outro';

// One slide of the year's film. Like the timeline, the server sends kinds and numbers and the app writes
// the words; titles and places are the couple's own.
export type StorySlide = {
  kind: StorySlideKind;
  durationMs: number;
  date: string | null;
  memoryId: string | null;
  photo: string | null;
  title: string | null;
  place: string | null;
  days: number | null;
  years: number | null;
  icon: string | null;
  slug: string | null;
  stats: { daysTogether: number; memories: number; tasks: number; nur: number } | null;
};

export type YearStory = {
  year: number;
  years: number[];
  // Ordering opens on 1 December of the year; the preview can be watched all year.
  open: boolean;
  // False while the server has no video renderer: the preview works, ordering is closed.
  canOrder: boolean;
  opensOn: string;
  priceKzt: number;
  appleProductId: string;
  googleProductId: string;
  memories: number;
  minMemories: number;
  durationMs: number;
  slides: StorySlide[];
  order: {
    status: 'making' | 'ready' | 'failed';
    orderedAt: string;
    paidByMe: boolean;
    readyAt: string | null;
    video: string | null;
  } | null;
};

// AI selections (Premium). Ideas come in the reader's language; `saved` is shared by both partners.
export type AiKind = 'date' | 'home' | 'film' | 'music';
export type AiBudget = 'any' | 'free' | 'low';

export type AiItem = {
  id: string;
  pickId: string;
  kind: AiKind;
  title: string;
  body: string;
  costKzt: number;
  durationMin: number;
  saved: boolean;
  savedAt: string | null;
};

export type AiPick = {
  id: string;
  kind: AiKind;
  budget: AiBudget;
  wish: string | null;
  byMe: boolean;
  createdAt: string;
  items: AiItem[];
};

// `available`: the plan lets the couple ask for new selections. `used` of `limit` this month; `resetsOn`
// is the first day of the next month.
export type Ai = { available: boolean; used: number; limit: number; resetsOn: string; picks: AiPick[]; saved: AiItem[] };

export type Redeemed = { kind: 'gift' | 'promo'; tier: Exclude<Plan, 'free'>; periodEnd: string };

export type Proposal = {
  id: string;
  fromMe: boolean;
  message: string;
  createdAt: string;
  answeredAt: string | null;
  accepted: boolean | null;
};

export type ProposalState = {
  canPropose: boolean;
  blocked: 'no_partner' | 'not_male' | 'married' | 'engaged' | 'pending' | 'later' | null;
  retryAt: string | null;
  engagedAt: string | null;
  pending: Proposal | null;
  last: Proposal | null;
};

export type PingKind = 'thinking' | 'wake_up';

export type Ping = { id: string; kind: PingKind; fromMe: boolean; createdAt: string; seenAt: string | null };

// incoming: the partner's pings not shown yet, oldest first. lastSent: my latest ping today.
export type PingState = {
  incoming: Ping[];
  lastSent: Ping | null;
  canThink: boolean;
  nextThinkingAt: string | null;
  thinkingLeftToday: number;
  canWakeUp: boolean;
  wakeUpBlocked: 'not_morning' | 'sent_today' | null;
  noPartner: boolean;
};
export type CountdownKind = 'anniversary' | 'trip' | 'wedding' | 'meeting' | 'other';

// nextDate is the day counted to (for a yearly one its next anniversary); daysLeft is 0 on the day;
// years is which anniversary nextDate is (0 for a one-off).
export type Countdown = {
  id: string;
  title: string;
  kind: CountdownKind;
  date: string;
  yearly: boolean;
  nextDate: string;
  daysLeft: number;
  years: number;
  past: boolean;
  createdByMe: boolean;
  createdAt: string;
};

// items: still ahead, nearest first; past: one-off ones whose day is over. The limit counts items only.
export type CountdownList = {
  items: Countdown[];
  past: Countdown[];
  plan: Plan;
  limit: number | null;
  active: number;
  canCreate: boolean;
};

export type CountdownInput = { title: string; kind: CountdownKind; date: string; yearly: boolean };

// The shared calendar. who is seen from the caller: "me", "partner" or "both".
export type PlanKind = 'work' | 'friends' | 'family' | 'sport' | 'trip' | 'study' | 'date' | 'other';
export type PlanWho = 'me' | 'partner' | 'both';

// date..endDate are yyyy-MM-dd (equal for a one-day plan); time is HH:mm or null for the whole day.
export type CalendarPlan = {
  id: string;
  title: string;
  kind: PlanKind;
  who: PlanWho;
  date: string;
  endDate: string;
  time: string | null;
  createdByMe: boolean;
  createdAt: string;
};

// A day other features put on the calendar. birthday: who is me/partner; anniversary: years together
// (slug "together" once the couple agreed their start, else years in the app); milestone: days together; holiday: slug; countdown: title, countdownId, countdownKind, years (yearly).
export type CalendarEvent = {
  date: string;
  kind: 'birthday' | 'anniversary' | 'milestone' | 'holiday' | 'countdown';
  slug: string | null;
  title: string | null;
  who: 'me' | 'partner' | null;
  years: number | null;
  days: number | null;
  countdownId: string | null;
  countdownKind: CountdownKind | null;
};

// active counts the plans whose last day is today or later; that is what the limit counts.
export type CalendarRange = {
  from: string;
  to: string;
  today: string;
  plans: CalendarPlan[];
  events: CalendarEvent[];
  plan: Plan;
  limit: number | null;
  active: number;
  canCreate: boolean;
};

export type PlanInput = {
  title: string;
  kind: PlanKind;
  who: PlanWho;
  date: string;
  endDate: string;
  time: string | null;
  allDay?: boolean;
};

export type ChessColorChoice = 'white' | 'black' | 'random';

export type ChessStatus =
  | 'active'
  | 'checkmate'
  | 'stalemate'
  | 'insufficient'
  | 'fifty_moves'
  | 'repetition'
  | 'resigned'
  | 'draw_agreed';

// A game between the partners, seen from this person. Moves are UCI ("e2e4", "e7e8q").
export type ChessGame = {
  id: string;
  myColor: 'white' | 'black';
  fen: string;
  moves: string[];
  turn: 'me' | 'partner' | null;
  inCheck: boolean;
  status: ChessStatus;
  result: 'win' | 'loss' | 'draw' | null;
  drawOffer: 'me' | 'partner' | null;
  startedByMe: boolean;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

// Game: the one going on, or else the last finished one. canPlay: Premium and the partner is there.
export type ChessState = {
  game: ChessGame | null;
  tally: { mine: number; partner: number; draws: number };
  plan: Plan;
  canPlay: boolean;
  noPartner: boolean;
  nurForGame: number;
};

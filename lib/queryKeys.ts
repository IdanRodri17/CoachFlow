// lib/queryKeys.ts — V19 (Step 2d): every TanStack Query key, in one place.
//
// WHY: keys used to be array literals copied across ~25 files, and TanStack
// matches an invalidation against a query key by PREFIX, element by element.
// When one copy drifted — V14 renamed the calendar's key to
// "scheduled-trainer-range" — six mutations that invalidate
// ["scheduled-trainer"] silently stopped refreshing it (fixed in 8966dc3).
// The same drift had also left the Money screen (["trainer-monthly-money-
// history"]) and the schedule-edit screen (["scheduled", id]) outside the
// families that their mutations invalidate.
//
// THE RULE: keys come in families.
//   - `all` is the family's prefix: what a mutation invalidates.
//   - every query key in the family starts with that prefix, so invalidating
//     `all` refreshes the list, the detail screens and every variant at once.
// New key? Add it here, inside the family it belongs to. Never write an
// array literal at a call site.
//
// Call sites: `useQuery({ queryKey: qk.templates.list, … })` and
// `queryClient.invalidateQueries({ queryKey: qk.templates.all })`.

type Id = string | null | undefined;
type SubjectKind = "app" | "managed";

export const qk = {
  roster: {
    all: ["roster-clients"] as const,
  },

  invites: {
    all: ["client-invites"] as const,
    byTrainer: (trainerId: Id) => ["client-invites", trainerId] as const,
  },

  myTrainerLinks: {
    all: ["my-trainer-links"] as const,
    byClient: (clientId: Id) => ["my-trainer-links", clientId] as const,
  },

  /** rpc("my_trainer") — the client's trainer (name on the client screens). */
  myTrainer: {
    all: ["my-trainer"] as const,
    own: (clientId: Id) => ["my-trainer", clientId] as const,
  },

  /** The trainer's scheduled workouts — calendar, Home's today list, busy times, edit screen. */
  scheduledTrainer: {
    all: ["scheduled-trainer"] as const,
    range: (start: string, end: string) => ["scheduled-trainer", "range", start, end] as const,
    today: (date: string) => ["scheduled-trainer", "today", date] as const,
    day: (date: string) => ["scheduled-trainer", "day", date] as const,
    one: (id: Id) => ["scheduled-trainer", "one", id] as const,
    /** trainer_attention (0029), "לתשומת לבך" on Home. Nested here because
     * risk and renewals follow the schedule: every calendar invalidation
     * refreshes it too. Package edits invalidate it explicitly. */
    attention: ["scheduled-trainer", "attention"] as const,
    /** client_workout_status (0008): each client's next session — the clients list. */
    clientStatus: ["scheduled-trainer", "client-status"] as const,
    /** ₪ owed per client (completed, unpaid × package price) — the clients list.
     * The paid toggle and package price edits invalidate it explicitly. */
    owed: ["scheduled-trainer", "owed"] as const,
    /** Most-booked clients of the last 30 days — quick-add (D21b). */
    frequent: (from: string) => ["scheduled-trainer", "frequent", from] as const,
    /** A group session's attendees (0035) — the attendance sheet (V23 Step 15). */
    group: (groupId: Id) => ["scheduled-trainer", "group", groupId] as const,
    /** One client's finished, unpaid sessions — the client card's list (2026-11-27). */
    unpaid: (kind: SubjectKind, refId: Id) => ["scheduled-trainer", "unpaid", kind, refId] as const,
  },

  /** client_insights (0054): the open nightly insights, "לתשומת לבך" on Home (I3). */
  insights: {
    all: ["insights"] as const,
    open: ["insights", "open"] as const,
  },

  /** The signed-in client's own scheduled workouts. */
  scheduledClient: {
    all: ["scheduled-client"] as const,
    upcoming: ["scheduled-client", "upcoming"] as const,
    previous: ["scheduled-client", "previous"] as const,
    week: (weekStart: string) => ["scheduled-client", "week", weekStart] as const,
  },

  templates: {
    all: ["templates"] as const,
    list: ["templates", "list"] as const,
    one: (id: Id) => ["templates", "one", id] as const,
    byIds: (ids: string[]) => ["templates", "by-ids", ids.join(",")] as const,
    exerciseCounts: ["templates", "exercise-counts"] as const,
    preview: (id: Id) => ["templates", "preview", id] as const,
    /** The Library's template cards: counts, minutes, muscles, assigned clients. */
    cards: ["templates", "cards"] as const,
  },

  exercises: {
    all: ["exercises"] as const,
    list: ["exercises", "list"] as const,
    one: (id: Id) => ["exercises", "one", id] as const,
    history: (exerciseId: Id, clientId: Id) => ["exercises", "history", exerciseId, clientId] as const,
    /** The standard library (0051) — "ספרייה כללית". */
    catalog: ["exercises", "catalog"] as const,
  },

  /**
   * Session packages. A client reads their own (`own`); the trainer reads a
   * subject's (`subject`). app/workout/[id].tsx invalidates both shapes.
   */
  package: {
    all: ["package"] as const,
    own: (userId: Id) => ["package", userId] as const,
    subject: (kind: SubjectKind, refId: Id) => ["package", kind, refId] as const,
    /** The schedule form's "until the package ends": balance + already-scheduled count. */
    left: (kind: SubjectKind | null, refId: Id) => ["package", "left", kind, refId] as const,
  },

  badges: {
    all: ["badges"] as const,
    own: (userId: Id) => ["badges", userId] as const,
    /** When the client's first workout was logged — the "first month" badge's countdown. */
    firstWorkout: (userId: Id) => ["badges", userId, "first-workout"] as const,
  },

  clientStreak: {
    all: ["client-streak"] as const,
    own: (clientId: Id) => ["client-streak", clientId] as const,
    /** One trainer's streak for the client — the workout finish tile. */
    byTrainer: (clientId: Id, trainerId: Id) => ["client-streak", clientId, trainerId] as const,
  },

  checkIns: {
    all: ["check-ins"] as const,
    own: (clientId: Id) => ["check-ins", clientId] as const,
    week: (clientId: Id, weekStart: string) => ["check-ins", clientId, "week", weekStart] as const,
    /** The trainer's "latest check-in" card on client detail. */
    latest: (refId: Id) => ["check-ins", refId, "latest"] as const,
  },

  progress: {
    all: ["progress"] as const,
    own: (clientId: Id) => ["progress", clientId] as const,
    /** "השיאים שלי": the client's latest PR per exercise (D28a). */
    prs: (clientId: Id) => ["progress", clientId, "prs"] as const,
  },

  /** trainer_monthly_money (0014) — Home's card, the Money screen's history. */
  money: {
    all: ["trainer-monthly-money"] as const,
    month: (monthKey: string) => ["trainer-monthly-money", monthKey] as const,
    history: ["trainer-monthly-money", "history"] as const,
  },

  clientRisk: {
    all: ["client-risk"] as const,
  },

  /** Trainer's client-detail screen (app/dashboard/[refId].tsx). */
  clientDetail: {
    all: ["client-detail"] as const,
    subject: (kind: SubjectKind, refId: Id) => ["client-detail", kind, refId] as const,
  },

  clientContext: {
    all: ["client-context"] as const,
    subject: (kind: SubjectKind, refId: Id) => ["client-context", kind, refId] as const,
    /** I4: working sets per muscle, last 14 days — the client card's muscle map.
     * Under client-context so a finished workout refreshes it too. */
    muscles: (kind: SubjectKind, refId: Id) => ["client-context", "muscles", kind, refId] as const,
  },

  clientNotes: {
    all: ["client-notes"] as const,
    subject: (refId: Id) => ["client-notes", refId] as const,
  },

  /** "חשוב לזכור" (0052): all of the trainer's lines, filtered per client in memory. */
  clientFacts: {
    all: ["client-facts"] as const,
  },

  nutritionPlan: {
    all: ["nutrition-plan"] as const,
    subject: (kind: SubjectKind, refId: Id) => ["nutrition-plan", kind, refId] as const,
    /** The client's own latest plan (read-only view). */
    latest: (userId: Id) => ["nutrition-plan", "latest", userId] as const,
  },

  shareCard: {
    all: ["share-card"] as const,
    own: (clientId: Id) => ["share-card", clientId] as const,
  },

  /** app/workout/[id].tsx and the open-workout card on Today. */
  workout: {
    session: (scheduledId: Id) => ["workout-session", scheduledId] as const,
    summary: (scheduledId: Id) => ["workout-summary", scheduledId] as const,
    /** Open workouts saved on the phone (D20g) — Today's "חזרה לאימון" card. */
    open: (userId: Id) => ["workout-open", userId] as const,
  },
};

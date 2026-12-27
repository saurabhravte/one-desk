import { z } from "zod";

/** PRD FR-D2: morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night. */
export const greetingPeriodSchema = z.enum(["morning", "afternoon", "evening", "night"]);

export const prioritySchema = z.enum(["urgent", "important", "normal", "low"]);

/** One email row on the dashboard (filled by Gmail in Phase 3). */
export const dashboardMailSchema = z.object({
  id: z.uuid(),
  threadId: z.string(),
  fromName: z.string().nullable(),
  fromEmail: z.email(),
  subject: z.string(),
  receivedAt: z.iso.datetime(),
  priority: prioritySchema,
});

/** One meeting row on the dashboard (filled by Calendar in Phase 4). */
export const dashboardMeetingSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  /** Google Meet link, when the event has one ("Join" shows 10 min before start). */
  meetUrl: z.url().nullable(),
});

/** Gmail or Calendar: whether it's connected, and its part of the summary. */
const sourceSchema = z.object({ connected: z.boolean() });

export const dashboardSummarySchema = z.object({
  /** Setup checklist state (T2.8). */
  onboarding: z.object({ checklistDismissed: z.boolean() }),
  greeting: z.object({
    period: greetingPeriodSchema,
    firstName: z.string().nullable(),
  }),
  /** IANA zone every date on the page is shown in (user_settings.timezone). */
  timeZone: z.string(),
  /** The user's local date, YYYY-MM-DD; the quote changes when it does. */
  localDate: z.iso.date(),
  quote: z.object({ text: z.string(), author: z.string() }).nullable(),
  /** When the person was last here (null on the first visit). "Missed" counts from it. */
  lastSeenAt: z.iso.datetime().nullable(),
  gmail: sourceSchema,
  calendar: sourceSchema,
  missed: z.object({
    mail: z.array(dashboardMailSchema),
    meetings: z.array(dashboardMeetingSchema),
  }),
  incoming: z.array(dashboardMailSchema),
  upcoming: z.array(dashboardMeetingSchema),
  /** null = the source isn't connected, so there is nothing to count. */
  stats: z.object({
    unread: z.number().int().nonnegative().nullable(),
    urgent: z.number().int().nonnegative().nullable(),
    meetingsToday: z.number().int().nonnegative().nullable(),
    missedSinceAway: z.number().int().nonnegative(),
    aiActionsThisWeek: z.number().int().nonnegative(),
  }),
  /**
   * What you and the assistant did per local day (history_log), covering the current
   * week, the current month and the last 14 days, oldest first. Future days are 0.
   */
  activity: z.object({
    /** 0 = Sunday … 6 = Saturday (user_settings.week_starts_on). */
    weekStartsOn: z.number().int().min(0).max(6),
    days: z.array(
      z.object({
        date: z.iso.date(),
        you: z.number().int().nonnegative(),
        assistant: z.number().int().nonnegative(),
      }),
    ),
  }),
  /** When this summary was computed (the "Last updated" line). */
  updatedAt: z.iso.datetime(),
});

export type GreetingPeriodValue = z.infer<typeof greetingPeriodSchema>;
export type DashboardMail = z.infer<typeof dashboardMailSchema>;
export type DashboardMeeting = z.infer<typeof dashboardMeetingSchema>;
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
export type DashboardActivityDay = DashboardSummary["activity"]["days"][number];

/** ⌘J overview (T7.5c, D26): the same groups as the dashboard, searchable on the server. */
export const overviewInputSchema = z.object({ query: z.string().trim().max(100).default("") });
export const overviewOutputSchema = z.object({
  missedMail: z.array(dashboardMailSchema),
  incoming: z.array(dashboardMailSchema),
  upcoming: z.array(dashboardMeetingSchema),
  missedMeetings: z.array(dashboardMeetingSchema),
});
export type Overview = z.infer<typeof overviewOutputSchema>;

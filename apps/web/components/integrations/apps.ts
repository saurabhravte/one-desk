import { Page } from "iconoir-react";
import type { ComponentType, SVGProps } from "react";
import {
  AtlassianLogo,
  GitHubLogo,
  GmailLogo,
  GoogleCalendarLogo,
  GoogleDriveLogo,
  GoogleMeetLogo,
  GoogleSheetsLogo,
  SlackLogo,
} from "./brand-logos";

export type Provider =
  | "gmail"
  | "google_calendar"
  | "google_meet"
  | "google_drive"
  | "google_sheets"
  | "google_docs"
  | "slack"
  | "github"
  | "jira";

/** Each app's page in OneDesk (Gmail and Calendar have their own sections). */
export type AppPage =
  | "/inbox"
  | "/calendar"
  | "/apps/meet"
  | "/apps/drive"
  | "/apps/sheets"
  | "/apps/docs"
  | "/apps/slack"
  | "/apps/github"
  | "/apps/jira";

export type AppInfo = {
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** One line: what it's for in OneDesk. */
  blurb: string;
  /** What OneDesk will do with it, in plain words (connect guide, step 1). */
  will: string[];
  /** Who shows the "Allow" page (connect guide, step 2). */
  vendor: "Google" | "Slack" | "GitHub" | "Atlassian";
  /** "Choose the account you use for …" (connect guide, step 2). */
  accountFor: string;
  /** What stops showing after Disconnect. */
  disconnectStops: string;
  /** Where people remove OneDesk's access completely. */
  accessUrl: string;
  /** The app's page in OneDesk. */
  page: AppPage;
};

const GOOGLE = "https://myaccount.google.com/connections";

/**
 * Plain-language copy for each app (PRD FR-I1–I2, DESIGN §5, T6.8). Each app shows its
 * own logo, in its own colours, from SVGL. Two gaps: SVGL has no Google Docs logo (a
 * generic page icon stands in) and no Jira logo (Atlassian's is used).
 */
export const APP_INFO: Record<Provider, AppInfo> = {
  gmail: {
    Icon: GmailLogo,
    blurb: "Read, sort and answer email without leaving OneDesk.",
    will: [
      "Show your messages and labels here",
      "Sort mail by priority so the important things come first",
      "Send, reply or archive only when you ask it to",
    ],
    vendor: "Google",
    accountFor: "email",
    disconnectStops: "your email",
    accessUrl: GOOGLE,
    page: "/inbox",
  },
  google_calendar: {
    Icon: GoogleCalendarLogo,
    blurb: "See your day and plan meetings next to your mail.",
    will: [
      "Show your events and who's coming",
      "Create or change events only when you confirm",
      "Add a Meet link to new meetings when you want one",
    ],
    vendor: "Google",
    accountFor: "your calendar",
    disconnectStops: "your events",
    accessUrl: GOOGLE,
    page: "/calendar",
  },
  google_meet: {
    Icon: GoogleMeetLogo,
    blurb: "Make a meeting link in one click and see your recent calls.",
    will: ["Make a new Google Meet link when you ask", "Show the meetings you joined recently"],
    vendor: "Google",
    accountFor: "Google Meet",
    disconnectStops: "your Meet links and recent calls",
    accessUrl: GOOGLE,
    page: "/apps/meet",
  },
  google_drive: {
    Icon: GoogleDriveLogo,
    blurb: "Find and open your files.",
    will: [
      "Search your files by name and text",
      "Open them in Google Drive with one click",
      "Never move, share or delete anything",
    ],
    vendor: "Google",
    accountFor: "your files",
    disconnectStops: "your files",
    accessUrl: GOOGLE,
    page: "/apps/drive",
  },
  google_sheets: {
    Icon: GoogleSheetsLogo,
    blurb: "Read your sheets and add rows.",
    will: [
      "Show your spreadsheets and what's in them",
      "Add a row only when you confirm it",
      "Never change or delete rows that are already there",
    ],
    vendor: "Google",
    accountFor: "your spreadsheets",
    disconnectStops: "your spreadsheets",
    accessUrl: GOOGLE,
    page: "/apps/sheets",
  },
  google_docs: {
    Icon: Page,
    blurb: "Find, read and create documents.",
    will: [
      "Show your documents and read them here",
      "Create a new document only when you confirm it",
      "Never edit or delete the documents you have",
    ],
    vendor: "Google",
    accountFor: "your documents",
    disconnectStops: "your documents",
    accessUrl: GOOGLE,
    page: "/apps/docs",
  },
  slack: {
    Icon: SlackLogo,
    blurb: "Read your channels and post messages.",
    will: [
      "Show your channels and their latest messages",
      "Post a message only when you confirm it",
      "Never delete or edit messages",
    ],
    vendor: "Slack",
    accountFor: "your team (workspace)",
    disconnectStops: "your Slack channels",
    accessUrl: "https://slack.com/apps/manage",
    page: "/apps/slack",
  },
  github: {
    Icon: GitHubLogo,
    blurb: "Keep track of your issues and pull requests.",
    will: [
      "Show the open issues and pull requests you're part of",
      "Open a new issue only when you confirm it",
      "Never change code, close issues or merge anything",
    ],
    vendor: "GitHub",
    accountFor: "your work",
    disconnectStops: "your issues and pull requests",
    accessUrl: "https://github.com/settings/applications",
    page: "/apps/github",
  },
  jira: {
    Icon: AtlassianLogo,
    blurb: "Track and update your issues.",
    will: [
      "Show the issues assigned to you",
      "Create an issue or move one only when you confirm it",
      "Never delete issues or change who they're assigned to",
    ],
    vendor: "Atlassian",
    accountFor: "Jira",
    disconnectStops: "your Jira issues",
    accessUrl: "https://id.atlassian.com/manage-profile/apps",
    page: "/apps/jira",
  },
};

/** Where people remove OneDesk's access at Google (disconnect dialog). */
export const GOOGLE_ACCESS_URL = GOOGLE;

import {
  Calendar,
  ChatBubble,
  ClipboardCheck,
  Code,
  Folder,
  Mail,
  Page,
  Table2Columns,
  VideoCamera,
} from "iconoir-react";
import type { ComponentType, SVGProps } from "react";

type Provider =
  | "gmail"
  | "google_calendar"
  | "google_meet"
  | "google_drive"
  | "google_sheets"
  | "google_docs"
  | "slack"
  | "github"
  | "jira";

export type AppInfo = {
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** One line: what it's for in OneDesk. */
  blurb: string;
  /** What OneDesk will do with it, in plain words (connect guide, step 1). */
  will: string[];
};

/**
 * Plain-language copy for each app (PRD FR-I1–I2, DESIGN §5). Generic icons only:
 * no product logos.
 */
export const APP_INFO: Record<Provider, AppInfo> = {
  gmail: {
    Icon: Mail,
    blurb: "Read, sort and answer email without leaving OneDesk.",
    will: [
      "Show your messages and labels here",
      "Sort mail by priority so the important things come first",
      "Send, reply or archive only when you ask it to",
    ],
  },
  google_calendar: {
    Icon: Calendar,
    blurb: "See your day and plan meetings next to your mail.",
    will: [
      "Show your events and who's coming",
      "Create or change events only when you confirm",
      "Add a Meet link to new meetings when you want one",
    ],
  },
  google_meet: { Icon: VideoCamera, blurb: "Start a meeting link in one click.", will: [] },
  google_drive: { Icon: Folder, blurb: "Find and open your files.", will: [] },
  google_sheets: { Icon: Table2Columns, blurb: "Read and add rows to your sheets.", will: [] },
  google_docs: { Icon: Page, blurb: "Find, read and create documents.", will: [] },
  slack: { Icon: ChatBubble, blurb: "Read channels and post messages.", will: [] },
  github: { Icon: Code, blurb: "Track issues and pull requests.", will: [] },
  jira: { Icon: ClipboardCheck, blurb: "Track and update your issues.", will: [] },
};

/** Where people remove OneDesk's access at Google (disconnect dialog). */
export const GOOGLE_ACCESS_URL = "https://myaccount.google.com/connections";
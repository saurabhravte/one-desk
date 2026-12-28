import type { SVGProps } from "react";
import { Atlassian } from "~/components/ui/svgs/atlassian";
import { Drive } from "~/components/ui/svgs/drive";
import { GithubDark } from "~/components/ui/svgs/githubDark";
import { GithubLight } from "~/components/ui/svgs/githubLight";
import { Gmail } from "~/components/ui/svgs/gmail";
import { Google } from "~/components/ui/svgs/google";
import { GoogleCalendar } from "~/components/ui/svgs/googleCalendar";
import { GoogleMeet } from "~/components/ui/svgs/googleMeet";
import { GoogleSheets } from "~/components/ui/svgs/googleSheets";
import { Slack } from "~/components/ui/svgs/slack";
import { cn } from "~/lib/utils";

/**
 * Brand logos from SVGL (svgl.app), in their own colours (DESIGN §2 exception). Each
 * starts at the same size as an iconoir icon (1.5em) so they line up with the rest of
 * the UI; a size class still wins. Logos are decoration: the app's name is always
 * written next to them.
 */
type LogoProps = SVGProps<SVGSVGElement>;
const ICON_SIZE = { width: "1.5em", height: "1.5em" } as const;

export const GmailLogo = (props: LogoProps) => <Gmail {...ICON_SIZE} {...props} />;
export const GoogleLogo = (props: LogoProps) => <Google {...ICON_SIZE} {...props} />;
export const GoogleCalendarLogo = (props: LogoProps) => (
  <GoogleCalendar {...ICON_SIZE} {...props} />
);
export const GoogleMeetLogo = (props: LogoProps) => <GoogleMeet {...ICON_SIZE} {...props} />;
export const GoogleDriveLogo = (props: LogoProps) => <Drive {...ICON_SIZE} {...props} />;
export const GoogleSheetsLogo = (props: LogoProps) => <GoogleSheets {...ICON_SIZE} {...props} />;
export const SlackLogo = (props: LogoProps) => <Slack {...ICON_SIZE} {...props} />;
/** Jira has no SVGL logo, so it shows Atlassian's, the company that makes it. */
export const AtlassianLogo = (props: LogoProps) => <Atlassian {...ICON_SIZE} {...props} />;

/** GitHub's mark is black on light and white on dark: the theme picks one. */
export function GitHubLogo({ className, ...props }: LogoProps) {
  return (
    <>
      <GithubLight {...ICON_SIZE} {...props} className={cn("shrink-0 dark:hidden", className)} />
      <GithubDark
        {...ICON_SIZE}
        {...props}
        className={cn("hidden shrink-0 dark:inline-block", className)}
      />
    </>
  );
}

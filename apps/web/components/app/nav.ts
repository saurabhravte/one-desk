import {
  Calendar,
  ClockRotateRight,
  HomeSimple,
  LightBulb,
  Mail,
  Sparks,
  ViewGrid,
} from "iconoir-react";

/** Main navigation (DESIGN §5: "Home" first). Order here is the order on screen. */
export const MAIN_NAV = [
  { to: "/", label: "Home", Icon: HomeSimple, exact: true },
  { to: "/inbox", label: "Inbox", Icon: Mail, exact: false },
  { to: "/calendar", label: "Calendar", Icon: Calendar, exact: false },
  { to: "/apps", label: "Apps", Icon: ViewGrid, exact: false },
  { to: "/ai", label: "Assistant", Icon: Sparks, exact: false },
  { to: "/history", label: "History", Icon: ClockRotateRight, exact: false },
  { to: "/requests", label: "Feature requests", Icon: LightBulb, exact: false },
] as const;

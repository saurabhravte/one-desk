import { ApiWarmUp } from "~/components/site/api-warm-up";
import { SiteFooter } from "~/components/site/site-footer";
import { SiteHeader } from "~/components/site/site-header";
import { SiteMotion } from "~/components/site/motion-provider";

/**
 * Home and How it works: static pages that never read from the API. They only send
 * one request to wake it (ApiWarmUp), so it is ready by the time someone signs in.
 */
export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteMotion>
      {/* Without JavaScript, scroll-revealed sections are simply shown. */}
      <noscript>
        <style>{"[data-reveal]{opacity:1!important;transform:none!important}"}</style>
      </noscript>
      <ApiWarmUp />
      <div className="flex min-h-screen flex-col">
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </div>
    </SiteMotion>
  );
}

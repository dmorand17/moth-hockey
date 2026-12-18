import Link from "next/link";
import type { Metadata } from "next";
import { SectionHeader } from "@/components/SectionHeader";
import { InstallGuide } from "@/components/InstallGuide";

export const metadata: Metadata = {
  title: "Get the app",
  description: "Add M.O.T.H Hockey to your iPhone or Android home screen.",
};

// Static route: takes precedence over /about/[section]. /install redirects here
// (next.config.ts) so the link is short enough to text to the team.
export default function GetTheAppPage() {
  return (
    <div className="space-y-6 md:space-y-8">
      <div className="rise">
        <Link
          href="/about"
          className="text-[14px] font-semibold text-ice hover:text-ink transition-colors inline-flex items-center min-h-11"
        >
          <span aria-hidden className="mr-1">←</span> About
        </Link>
        <div className="mt-2">
          <SectionHeader
            eyebrow="Home screen"
            title="Get the app"
            subtitle="Scores, standings and your next game, one tap from your home screen. No app store, no updates, no stretching required."
            size="lg"
            as="h1"
          />
        </div>
      </div>
      <div className="rise delay-1 max-w-4xl">
        <InstallGuide />
      </div>
    </div>
  );
}

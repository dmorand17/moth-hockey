import Link from "next/link";
import type { Metadata } from "next";
import { SectionHeader } from "@/components/SectionHeader";

export const metadata: Metadata = {
  title: "About",
  description: "About the Mostly Over The Hill hockey league: history, rules and FAQ.",
};

const sections = [
  { href: "/about/league", title: "About the league", description: "History, format, and how to get in touch." },
  { href: "/about/rules", title: "Rules", description: "Penalty shots, OT, shootout — what's different about M.O.T.H." },
  { href: "/about/faq", title: "FAQ", description: "Common questions from players, subs, and spectators." },
  { href: "/about/app", title: "Get the app", description: "Add M.O.T.H to your iPhone or Android home screen." },
];

export default function AboutPage() {
  return (
    <div className="space-y-6 md:space-y-8">
      <div className="rise">
        <SectionHeader
          eyebrow="The M.O.T.H league"
          title="About M.O.T.H"
          subtitle="Mostly Over The Hill — hockey for the rest of us."
          size="lg"
          as="h1"
        />
      </div>

      <ul className="rise delay-1 max-w-2xl divide-y divide-rule border-y border-rule">
        {sections.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className="flex items-center gap-4 min-h-[52px] py-3 group">
              <span className="min-w-0 flex-1">
                <h2 className="text-[18px] font-bold leading-6 text-ink group-hover:text-ice transition-colors">
                  {s.title}
                </h2>
                <p className="mt-0.5 text-[14px] leading-5 text-ink-faint">{s.description}</p>
              </span>
              <span aria-hidden className="text-[18px] text-ink-faint group-hover:text-ice transition-colors">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

import Link from "next/link";
import { Logo } from "@/components/shared/common";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" aria-label="Home"><Logo /></Link>
      <h1 className="mt-8 text-3xl font-extrabold">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Last updated {updated}</p>
      <div className="mt-6 space-y-3 text-[15px] leading-7 [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-bold">{children}</div>
    </div>
  );
}

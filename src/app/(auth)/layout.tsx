import Link from "next/link";
import { Logo } from "@/components/shared/common";
import { Card } from "@/components/ui/card";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-safe flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <Link href="/" aria-label="Office Snack Club home" className="mb-6"><Logo /></Link>
      <Card className="w-full max-w-sm p-6">{children}</Card>
      <p className="mt-6 text-xs text-muted-foreground">Dish is yours. ❤️</p>
    </div>
  );
}

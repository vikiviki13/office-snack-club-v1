import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-extrabold">We couldn’t find that page</h1>
      <p className="text-sm text-muted-foreground">The link may be wrong, or you may not have access to it.</p>
      <Link href="/" className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Go home</Link>
    </div>
  );
}

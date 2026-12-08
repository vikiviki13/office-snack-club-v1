import { Logo } from "@/components/shared/common";

export default function SetupRequired() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6">
      <Logo />
      <h1 className="text-2xl font-extrabold">Connect Firebase to continue</h1>
      <p className="text-sm text-muted-foreground">Office Snack Club needs your Firebase project settings. Copy <code>.env.example</code> to <code>.env.local</code>, fill in the Firebase web config and the service-account credentials, deploy the Firestore rules, then restart the dev server.</p>
      <p className="text-sm text-muted-foreground">Full steps are in <strong>OFFICE-SNACK-CLUB-SETUP-GUIDE.md</strong>.</p>
    </div>
  );
}

import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { getPaymentSettings } from "@/lib/db/queries";
import { updateOrgSettingsAction } from "@/features/organizations/actions";
import { signedUrl } from "@/lib/storage";
import { Flash, PageHeader } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { SubmitButton } from "@/components/shared/submit-button";
import { InstallApp } from "@/components/shared/pwa";
import { PaymentSettingsForm } from "@/features/payments/settings-form";
import { getProvider } from "@/lib/payments/provider";
import { isWhatsAppCloudConfigured } from "@/lib/whatsapp/cloud";
import { can, DEFAULT_APPROVAL_HIERARCHY, ROLE_LABELS } from "@/lib/permissions";
import type { OrgRole } from "@/types";

export const metadata: Metadata = { title: "Settings" };

const APPROVAL_CANDIDATES: OrgRole[] = ["owner", "admin", "finance_manager", "organizer"];
const TIMEZONES = ["Asia/Kolkata", "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Asia/Dubai", "Asia/Singapore"];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const sp = await searchParams;
  const { active, profile } = await requireManager();
  const org = active.organizations;
  const settings = await getPaymentSettings(active.org_id);
  const provider = getProvider();
  const canConfigurePayments = can(active.role, "payment.configure", profile.is_super_admin);
  const canEditOrg = can(active.role, "org.settings", profile.is_super_admin);
  const logoUrl = org.logo_path ? await signedUrl(org.logo_path, 3600) : null;

  const hierarchy = org.approval_hierarchy ?? DEFAULT_APPROVAL_HIERARCHY;
  const notifPrefs = org.notification_preferences ?? {
    email_enabled: true,
    in_app_enabled: true,
    event_reminders: true,
    payment_updates: true,
    approval_requests: true,
    task_reminders: true,
  };

  return (
    <>
      <PageHeader title="Settings" description={org.name} />
      <Flash error={sp.error} message={sp.saved ? "Organization settings saved." : undefined} />

      <div className="flex flex-col gap-5">
        {canEditOrg ? (
          <Card>
            <CardHeader>
              <CardTitle>Organization Profile, Defaults & Governance</CardTitle>
              <CardDescription>Configure organization identity, timezone, currency, approval hierarchy, and notification defaults.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={updateOrgSettingsAction} className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-muted-foreground">
                  Organization name
                  <Input name="name" required defaultValue={org.name} className="mt-1 font-normal" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Organization logo (optional)
                  <Input name="logo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 py-2 font-normal" />
                </label>
                {logoUrl ? (
                  <div className="sm:col-span-2">
                    <img src={logoUrl} alt={`${org.name} logo`} className="h-12 w-auto rounded-lg border border-border object-contain p-1" />
                  </div>
                ) : null}
                <label className="text-xs font-semibold text-muted-foreground">
                  Contact email
                  <Input name="contact_email" type="email" defaultValue={org.contact_email ?? ""} placeholder="snacks@company.com" className="mt-1 font-normal" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Contact phone
                  <Input name="contact_phone" type="tel" defaultValue={org.contact_phone ?? ""} placeholder="+919876543210" className="mt-1 font-normal" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Timezone
                  <Select name="timezone" defaultValue={org.timezone} className="mt-1 font-normal">
                    {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                  </Select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Default currency
                  <Select name="default_currency" defaultValue={org.default_currency ?? "INR"} className="mt-1 font-normal">
                    {["INR", "USD", "EUR", "GBP", "AED"].map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Date format
                  <Select name="date_format" defaultValue={org.date_format ?? "DD/MM/YYYY"} className="mt-1 font-normal">
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  </Select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Default event location
                  <Input name="default_location" defaultValue={org.event_defaults?.location ?? "Office Cafeteria"} className="mt-1 font-normal" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Default contribution amount
                  <Input name="default_contribution" type="number" min="0" step="0.5" defaultValue={org.event_defaults?.contribution_amount ?? 30} className="mt-1 font-normal" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Default event visibility
                  <Select name="default_visibility" defaultValue={org.event_defaults?.visibility ?? "organization"} className="mt-1 font-normal">
                    <option value="organization">Organization members</option>
                    <option value="invite_link">Anyone with invite link</option>
                  </Select>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-2">
                  <input type="checkbox" name="default_requires_approval" defaultChecked={Boolean(org.event_defaults?.requires_approval)} className="size-4 accent-[rgb(var(--primary))]" />
                  Require approval by default for new events
                </label>

                <div className="space-y-3 rounded-xl border border-border p-4 sm:col-span-2">
                  <p className="text-sm font-bold">Configurable approval hierarchy</p>
                  {(
                    [
                      ["event_approval_roles", "Event approval", hierarchy.event_approval_roles],
                      ["expense_approval_roles", "Expense approval", hierarchy.expense_approval_roles],
                      ["refund_approval_roles", "Refund approval", hierarchy.refund_approval_roles],
                      ["settlement_approval_roles", "Settlement closure approval", hierarchy.settlement_approval_roles],
                    ] as const
                  ).map(([field, label, selected]) => (
                    <div key={field} className="space-y-1">
                      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
                      <div className="flex flex-wrap gap-3 text-xs">
                        {APPROVAL_CANDIDATES.map((r) => (
                          <label key={r} className="flex items-center gap-1.5">
                            <input type="checkbox" name={field} value={r} defaultChecked={selected.includes(r)} className="size-4 accent-[rgb(var(--primary))]" />
                            {ROLE_LABELS[r]}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 rounded-xl border border-border p-4 sm:col-span-2">
                  <p className="text-sm font-bold">Notification preferences</p>
                  <div className="grid gap-2 text-xs sm:grid-cols-3">
                    <label className="flex items-center gap-2"><input type="checkbox" name="in_app_enabled" defaultChecked={notifPrefs.in_app_enabled} className="size-4 accent-[rgb(var(--primary))]" /> In-app notifications</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="email_enabled" defaultChecked={notifPrefs.email_enabled} className="size-4 accent-[rgb(var(--primary))]" /> Email notifications</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="event_reminders" defaultChecked={notifPrefs.event_reminders} className="size-4 accent-[rgb(var(--primary))]" /> Event reminders</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="payment_updates" defaultChecked={notifPrefs.payment_updates} className="size-4 accent-[rgb(var(--primary))]" /> Payment updates</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="approval_requests" defaultChecked={notifPrefs.approval_requests} className="size-4 accent-[rgb(var(--primary))]" /> Approval requests</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="task_reminders" defaultChecked={notifPrefs.task_reminders} className="size-4 accent-[rgb(var(--primary))]" /> Task reminders</label>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <SubmitButton pendingText="Saving…">Save organization settings</SubmitButton>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader><CardTitle>Payments</CardTitle><CardDescription>Where contributions go. Members see the payee name and UPI ID on their payment page.</CardDescription></CardHeader>
          <CardContent>
            {canConfigurePayments ? (
              <PaymentSettingsForm settings={settings} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Current UPI ID: <strong className="text-foreground">{settings?.upi_id || "Not configured"}</strong> · Payee: <strong className="text-foreground">{settings?.payee_name || "—"}</strong>. Only organization admins or finance managers can change payment settings.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Integrations</CardTitle><CardDescription>Optional. The app works fully without them.</CardDescription></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3"><span>Automated payment verification ({provider.name})</span><Badge tone={provider.mode === "automated" ? "success" : "neutral"}>{provider.mode === "automated" ? "Configured" : "Manual mode"}</Badge></div>
            <div className="flex items-center justify-between gap-3"><span>WhatsApp Business Cloud API</span><Badge tone={isWhatsAppCloudConfigured() ? "success" : "neutral"}>{isWhatsAppCloudConfigured() ? "Configured" : "Click-to-chat only"}</Badge></div>
            <p className="text-xs text-muted-foreground">Provider keys are server environment variables and are never shown here. See the payment integration guide.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Install the app</CardTitle></CardHeader>
          <CardContent><InstallApp variant="default" /><p className="mt-2 text-xs text-muted-foreground">If no button appears, your browser may already have it installed or doesn’t support install prompts. On iPhone use Safari → Share → Add to Home Screen.</p></CardContent>
        </Card>
      </div>
    </>
  );
}

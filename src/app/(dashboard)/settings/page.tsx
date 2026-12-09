import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { getPaymentSettings } from "@/lib/db/queries";
import { PageHeader } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InstallApp } from "@/components/shared/pwa";
import { PaymentSettingsForm } from "@/features/payments/settings-form";
import { getProvider } from "@/lib/payments/provider";
import { isWhatsAppCloudConfigured } from "@/lib/whatsapp/cloud";
import { OrganizationTimezoneForm } from "@/features/organizations/settings-form";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { active, profile } = await requireManager();
  const settings = await getPaymentSettings(active.org_id);
  const provider = getProvider();
  return (
    <>
      <PageHeader title="Settings" description={active.organizations.name} />
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader><CardTitle>Organization</CardTitle><CardDescription>{active.organizations.slug} · dates and event times follow this timezone.</CardDescription></CardHeader>
          <CardContent>
            {can(active.role, "org.settings", profile.is_super_admin) ? <OrganizationTimezoneForm timezone={active.organizations.timezone || "Asia/Kolkata"} /> : <p className="text-sm">Timezone: <span className="font-semibold">{active.organizations.timezone || "Asia/Kolkata"}</span>. Ask an administrator to change it.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Payments</CardTitle><CardDescription>Where contributions go. Members see the payee name and UPI ID on their payment page.</CardDescription></CardHeader>
          <CardContent><PaymentSettingsForm settings={settings} /></CardContent>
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

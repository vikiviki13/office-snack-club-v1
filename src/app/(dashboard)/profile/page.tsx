import type { Metadata } from "next";
import { requireOrgContext } from "@/lib/auth";
import { PageHeader } from "@/components/shared/common";
import { Card, CardContent } from "@/components/ui/card";
import { InstallApp } from "@/components/shared/pwa";
import { ProfileForm } from "@/features/authentication/forms";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { profile, active } = await requireOrgContext();
  return (
    <>
      <PageHeader title="Profile" description={`${active.organizations.name} · ${active.role}`} />
      <Card><CardContent><ProfileForm name={profile!.full_name} phone={profile!.phone} email={profile!.email} employeeId={profile!.employee_id} department={profile!.department} /></CardContent></Card>
      <div className="mt-5"><InstallApp variant="default" /></div>
    </>
  );
}

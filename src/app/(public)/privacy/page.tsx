import type { Metadata } from "next";
import { LegalPage } from "@/components/shared/legal";

export const metadata: Metadata = { title: "Privacy policy" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="4 December 2026">
      <h2>What we collect</h2>
      <p>Your name, email and optional mobile number; the events you join; and payment records (amount, internal reference, the UPI transaction reference you type, and any proof image you upload).</p>
      <h2>What we never collect</h2>
      <p>UPI PINs, banking passwords, OTPs, card details, bank statements or SMS messages. Never share these with anyone, including organizers.</p>
      <h2>Who can see your data</h2>
      <p>Only members of your organization can see its events. Organizers and admins can see participants and payment records for their organization. Other participants cannot see your payments. Proof images are stored privately and shown only to you and your organizers.</p>
      <h2>WhatsApp</h2>
      <p>WhatsApp sharing opens WhatsApp on your device with a prefilled message. We don’t send messages on your behalf unless your organization has set up the optional WhatsApp Business integration.</p>
      <h2>Your choices</h2>
      <p>You can update your profile at any time. To delete your account or data, contact your organization admin or the operator of this installation.</p>
      <p><em>This template describes how the software behaves. The operator of each installation is responsible for adapting it to their legal requirements.</em></p>
    </LegalPage>
  );
}

import type { Metadata } from "next";
import { LegalPage } from "@/components/shared/legal";

export const metadata: Metadata = { title: "Terms and conditions" };

export default function Terms() {
  return (
    <LegalPage title="Terms and conditions" updated="4 December 2026">
      <h2>What this service does</h2>
      <p>Office Snack Club helps colleagues organize snack events, record contributions and share invitations. It is a coordination tool, not a bank or payment processor.</p>
      <h2>Payments</h2>
      <p>With manual payments, money moves directly between you and the organizer through your UPI app. A payment counts as confirmed only after an organizer verifies it in the app. Scanning a QR code or returning from a UPI app does not confirm a payment.</p>
      <h2>Refunds and balances</h2>
      <p>Refunds and any leftover balance are arranged between you and the organizer. The app records them but does not move money.</p>
      <h2>Acceptable use</h2>
      <p>Don’t submit false transaction references or edited screenshots. Duplicate or fraudulent submissions can be rejected and removed by organizers.</p>
      <h2>Availability</h2>
      <p>The service is provided as is. Offline mode cannot confirm payments or sync changes.</p>
    </LegalPage>
  );
}

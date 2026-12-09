import { formatCurrencyTotals, formatMoney, formatTime } from "@/lib/utils/format";

/** wa.me click-to-chat link. This only opens WhatsApp with the text prefilled — the user still taps Send. */
export function waLink(text: string, phone?: string | null): string {
  const digits = phone ? phone.replace(/[^0-9]/g, "") : "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

interface EventLike {
  dish_name: string;
  contribution_amount: number | string;
  currency: string;
  serving_time: string;
  location: string;
  collection_deadline?: string;
}

export function inviteMessage(e: EventLike, link: string, tz?: string): string {
  return [
    "🥘 OFFICE SNACK CLUB",
    "",
    `Today's dish: ${e.dish_name}`,
    "",
    `Contribution: ${formatMoney(e.contribution_amount, e.currency)} per person.`,
    "",
    `Serving time: ${formatTime(e.serving_time, tz)}.`,
    "",
    `Location: ${e.location}.`,
    "",
    "Want to join us?",
    "",
    "Join and complete your payment here:",
    link,
    "",
    "Dish is yours. ❤️",
  ].join("\n");
}

export function paymentRequestMessage(e: EventLike, name: string, reference: string, link: string): string {
  return `Hi ${name}, your contribution for ${e.dish_name} is ${formatMoney(e.contribution_amount, e.currency)}.\nPay and submit your UPI transaction reference here:\n${link}\nReference: ${reference}`;
}

export function paymentReminderMessage(e: EventLike, name: string, link: string, tz?: string): string {
  const by = e.collection_deadline ? ` before ${formatTime(e.collection_deadline, tz)}` : "";
  return `Hi ${name}, a friendly reminder to pay ${formatMoney(e.contribution_amount, e.currency)} for ${e.dish_name}${by}.\n${link}`;
}

export function snackReadyMessage(e: EventLike, tz?: string): string {
  return [
    "🥘 SNACKS ARE READY!",
    "",
    `Today's dish: ${e.dish_name}.`,
    "",
    "Your evening snack is ready!",
    "",
    `📍 Location: ${e.location}.`,
    "",
    `🕓 Time: ${formatTime(e.serving_time, tz)}.`,
    "",
    "Come and enjoy!",
    "",
    "Dish is yours. ❤️",
  ].join("\n");
}

export function cancellationMessage(e: EventLike): string {
  return `⚠️ ${e.dish_name} snack event is cancelled. If you already paid, the organizer will arrange your refund.`;
}

export function summaryMessage(e: EventLike, paid: number, joined: number, collected: number | Record<string, number>): string {
  const amount = typeof collected === "number" ? formatMoney(collected, e.currency) : formatCurrencyTotals(collected);
  return `🥘 ${e.dish_name} — summary\nJoined: ${joined}\nConfirmed payments: ${paid}\nCollected: ${amount}\nDish is yours. ❤️`;
}

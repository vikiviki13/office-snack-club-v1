"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Flash } from "@/components/shared/common";
import { eventSchema, type EventInput } from "@/lib/validations";
import { saveEventAction } from "./actions";

export function EventForm({ defaults, eventId, organizers, currentPhoto }: { defaults: EventInput; eventId?: string; organizers: { id: string; name: string }[]; currentPhoto?: string | null }) {
  const [pending, start] = useTransition();
  const [serverError, setServerError] = useState<string>();
  const { register, handleSubmit, setError, formState: { errors } } = useForm<EventInput>({ resolver: zodResolver(eventSchema), defaultValues: defaults });

  const onSubmit = handleSubmit((values, e) => {
    setServerError(undefined);
    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => fd.set(k, v == null ? "" : String(v)));
    const photo = (e?.target as HTMLFormElement | undefined)?.elements.namedItem("dish_photo") as HTMLInputElement | null;
    if (photo?.files?.[0]) fd.set("dish_photo", photo.files[0]);
    if (eventId) fd.set("id", eventId);
    start(async () => {
      const res = await saveEventAction(fd); // redirects on success
      if (res?.fieldErrors) Object.entries(res.fieldErrors).forEach(([k, m]) => setError(k as keyof EventInput, { message: m }));
      if (res?.error) setServerError(res.error);
    });
  });

  const err = (k: keyof EventInput) => errors[k]?.message as string | undefined;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <Flash error={serverError} />
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Event title" htmlFor="title" error={err("title")} className="sm:col-span-2"><Input id="title" {...register("title")} placeholder="Friday evening snacks" /></Field>
        <Field label="Dish name" htmlFor="dish_name" error={err("dish_name")}><Input id="dish_name" {...register("dish_name")} placeholder="Onion Bajji" /></Field>
        <Field label="Dish photo" htmlFor="dish_photo" error={err("dish_photo" as keyof EventInput)} hint={currentPhoto ? "A photo is already set. Choose a file to replace it." : "JPG, PNG or WebP, up to 4 MB."}><Input id="dish_photo" name="dish_photo" type="file" accept="image/jpeg,image/png,image/webp" className="py-2" /></Field>
        <Field label="Dish description" htmlFor="dish_description" error={err("dish_description")} className="sm:col-span-2"><Textarea id="dish_description" {...register("dish_description")} rows={2} /></Field>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Event date" htmlFor="event_date" error={err("event_date")}><Input id="event_date" type="date" {...register("event_date")} /></Field>
        <Field label="Contribution per person" htmlFor="contribution_amount" error={err("contribution_amount")}><Input id="contribution_amount" type="number" inputMode="decimal" step="0.5" min="1" {...register("contribution_amount")} /></Field>
        <Field label="Collection deadline" htmlFor="collection_deadline" error={err("collection_deadline")}><Input id="collection_deadline" type="datetime-local" {...register("collection_deadline")} /></Field>
        <Field label="Serving time" htmlFor="serving_time" error={err("serving_time")}><Input id="serving_time" type="datetime-local" {...register("serving_time")} /></Field>
        <Field label="Serving location" htmlFor="location" error={err("location")}><Input id="location" {...register("location")} placeholder="Office Cafeteria" /></Field>
        <Field label="Maximum participants" htmlFor="max_participants" error={err("max_participants")} hint="Leave blank for no limit."><Input id="max_participants" type="number" inputMode="numeric" min="1" {...register("max_participants")} /></Field>
        <Field label="Currency" htmlFor="currency" error={err("currency")}>
          <Select id="currency" {...register("currency")}>{["INR", "USD", "EUR", "GBP", "AED"].map((c) => <option key={c}>{c}</option>)}</Select>
        </Field>
        <Field label="Organizer" htmlFor="organizer_id" error={err("organizer_id")}>
          <Select id="organizer_id" {...register("organizer_id")}>{organizers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </Field>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Who can join" htmlFor="visibility" error={err("visibility")} hint="Invite-link events let people outside the organization join with the link.">
          <Select id="visibility" {...register("visibility")}>
            <option value="organization">Members of my organization</option>
            <option value="invite_link">Anyone with the invitation link</option>
          </Select>
        </Field>
        <Field label="Payment method" htmlFor="payment_method" error={err("payment_method")} hint="Automated needs a payment provider; see the payment integration guide.">
          <Select id="payment_method" {...register("payment_method")}>
            <option value="manual">Manual verification (UPI)</option>
            <option value="automated">Automated verification (provider webhook)</option>
          </Select>
        </Field>
        <Field label="About this event" htmlFor="description" error={err("description")} className="sm:col-span-2"><Textarea id="description" {...register("description")} rows={2} /></Field>
        <Field label="Special instructions" htmlFor="special_instructions" error={err("special_instructions")} className="sm:col-span-2"><Textarea id="special_instructions" {...register("special_instructions")} rows={2} placeholder="Bring your own plate, contains onions…" /></Field>
      </section>

      <div className="flex gap-2">
        <Button type="submit" size="lg" disabled={pending}>{pending ? "Saving…" : eventId ? "Save changes" : "Save as draft"}</Button>
      </div>
    </form>
  );
}

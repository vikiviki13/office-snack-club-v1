"use client";

import { useId, useRef, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { SubmitButton } from "@/components/shared/submit-button";

type Action = (formData: FormData) => void | Promise<void>;

export function ConfirmSubmit({
  action, fields, label, title, description, confirmLabel = "Confirm", variant = "outline", className, children,
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: ButtonProps["variant"];
  className?: string;
  children?: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();

  function open() {
    const dialog = dialogRef.current;
    if (dialog?.showModal) dialog.showModal();
    else if (window.confirm(`${title}\n\n${description}`)) formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} action={action} className={className}>
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      <Button type="button" variant={variant} onClick={open}>{label}</Button>
      <dialog ref={dialogRef} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        className="w-[min(92vw,28rem)] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-slate-950/50">
        <div className="p-5">
          <h2 id={`${id}-title`} className="text-lg font-bold">{title}</h2>
          <p id={`${id}-description`} className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>Cancel</Button>
            <SubmitButton variant={variant === "danger" ? "danger" : "default"} pendingText="Saving…">{confirmLabel}</SubmitButton>
          </div>
        </div>
      </dialog>
    </form>
  );
}

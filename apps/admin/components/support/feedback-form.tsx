"use client"; // controlled fields, so a failed save keeps what was typed

import { startTransition, useActionState, useState } from "react";
import { Button } from "@rakhal/ui/ui/button";
import { updateFeedbackAction } from "@/lib/actions/feedback";
import { FEEDBACK_STATUSES } from "@/lib/actions/feedback-request";
import { initialActionState, type ActionState } from "@/lib/actions/support-state";
import { humanizeEnum } from "@/lib/format";
import { Spinner } from "@rakhal/ui/ui/spinner";

const field = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";

export function FeedbackForm({ id, status, adminNote }: { id: string; status: string; adminNote: string | null }) {
  const [next, setNext] = useState(status);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState(adminNote ?? "");
  const [state, action, pending] = useActionState(async (previous: ActionState, formData: FormData) => {
    const result = await updateFeedbackAction(id, previous, formData);
    if (result.ok) setReply("");
    return result;
  }, initialActionState);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
    >
      {state.message ? (
        <p
          role={state.ok ? "status" : "alert"}
          className={`rounded-md px-3 py-2 text-sm ${state.ok ? "bg-success-tint" : "bg-destructive-tint text-destructive"}`}
        >
          {state.message}
        </p>
      ) : null}
      <input type="hidden" name="expectedStatus" value={status} />
      <div className="space-y-1">
        <label htmlFor={`status-${id}`} className="text-sm font-medium">
          Status
        </label>
        <select id={`status-${id}`} name="status" value={next} onChange={(e) => setNext(e.target.value)} className={`${field} capitalize`}>
          {FEEDBACK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanizeEnum(s)}
            </option>
          ))}
        </select>
        {state.errors?.status ? <p className="text-xs text-destructive">{state.errors.status}</p> : null}
      </div>
      <div className="space-y-1">
        <label htmlFor={`reply-${id}`} className="text-sm font-medium">
          Reply to the user (they will see this)
        </label>
        <textarea id={`reply-${id}`} name="reply" rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className={field} />
        {state.errors?.reply ? <p className="text-xs text-destructive">{state.errors.reply}</p> : null}
      </div>
      <div className="space-y-1">
        <label htmlFor={`note-${id}`} className="text-sm font-medium">
          Internal note (team only)
        </label>
        <textarea id={`note-${id}`} name="adminNote" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        {state.errors?.adminNote ? <p className="text-xs text-destructive">{state.errors.adminNote}</p> : null}
      </div>
      <p className="text-xs text-muted-foreground">A new status or a reply notifies the user.</p>
      <Button type="submit" disabled={pending}>
        {pending ? <Spinner /> : null}
        Save
      </Button>
    </form>
  );
}

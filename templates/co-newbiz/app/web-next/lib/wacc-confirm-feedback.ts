// Feedback state of the WACC confirm forms. Each submit bumps `seq` (used as the React key of the
// message), so a repeated identical error re-mounts and is announced again.

export type WaccForm = "capm" | "direct";

export interface WaccFeedback {
  form: WaccForm;
  kind: "error" | "success";
  text: string;
  warningsCount: number;
  seq: number;
}

/** `prevSeq` is the last sequence number handed out (kept in a ref, so clearing the feedback never resets it). */
export function nextFeedback(
  prevSeq: number,
  next: { form: WaccForm; kind: "error" | "success"; text: string; warningsCount?: number },
): WaccFeedback {
  return { ...next, warningsCount: next.warningsCount ?? 0, seq: prevSeq + 1 };
}

/** Feedback shows only inside the form that produced it. */
export function feedbackFor(fb: WaccFeedback | null, form: WaccForm): WaccFeedback | null {
  return fb && fb.form === form ? fb : null;
}

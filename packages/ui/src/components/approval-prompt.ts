/** One row of the agent's own option list, in its own words. */
export interface ApprovalOption {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  /** The agent's own keys for the row; empty for a row only the cursor reaches. */
  readonly keys: readonly string[];
  /** The agent's No row. */
  readonly declines: boolean;
  /** The row takes typed text. */
  readonly typed: boolean;
  /** A multi-select row's box, as checked on screen. */
  readonly checked?: boolean;
}

/** An interactive prompt as the agent drew it on its live screen: a permission, a question, or a plan to approve. */
export interface ApprovalPrompt {
  readonly agent: string;
  readonly kind: "permission" | "question" | "plan";
  /** The agent's own verb phrase: "wants to run", "asks a question". */
  readonly asks: string;
  /** The dialog's own question line. */
  readonly question: string;
  /** The exact command, file or question an answer applies to, shown whole: never truncated. */
  readonly command: string;
  /** A diff, a new file's text, a plan, the answers about to be submitted. */
  readonly body: string;
  /** The agent's own lines above the dialog: what it is about to do and why. */
  readonly context: readonly string[];
  /** Files the dialog names. */
  readonly files: readonly string[];
  readonly multi: boolean;
  readonly options: readonly ApprovalOption[];
  readonly cancel?: { readonly key: string; readonly label: string };
  readonly step?: { readonly index: number; readonly count: number; readonly titles: readonly string[] };
}

/** What the person chose: one row, typed text for a row that takes it, the rows to leave checked, or the cancel. */
export type ApprovalChoice =
  | { readonly kind: "option"; readonly option: string }
  | { readonly kind: "text"; readonly option: string; readonly text: string }
  | { readonly kind: "checked"; readonly options: readonly string[] }
  | { readonly kind: "cancel" };

/**
 * waiting: answerable. sending: the host is checking the prompt is still on the live screen, then pressing the keys.
 * stale: the prompt went away before anything was pressed. answered: the keys were delivered, here or elsewhere, with
 * the answer in the agent's own words. failed: the answer broke off (a dropped connection) and nothing was pressed.
 * elsewhere: another answer holds the prompt now. unknown: the key press failed after it was sent, so it may have
 * reached the agent; nothing more is offered, since a second press could answer a later prompt.
 */
export type ApprovalBannerState =
  | { readonly kind: "waiting" }
  | { readonly kind: "sending"; readonly choice: ApprovalChoice }
  | { readonly kind: "stale" }
  | { readonly kind: "answered"; readonly label: string; readonly declined: boolean; readonly where: string }
  | { readonly kind: "failed"; readonly choice: ApprovalChoice }
  | { readonly kind: "elsewhere"; readonly where: string }
  | { readonly kind: "unknown" };

/** The answer in the agent's own words: a row's label, the checked rows, or the cancel. */
export function choiceLabel(prompt: ApprovalPrompt, choice: ApprovalChoice): string {
  const label = (id: string) => prompt.options.find((option) => option.id === id)?.label ?? id;
  switch (choice.kind) {
    case "option":
    case "text":
      return label(choice.option);
    case "checked":
      return choice.options.map(label).join(", ") || "None";
    case "cancel":
      return prompt.cancel?.label ?? "Cancel";
  }
}

export const stepText = (step: NonNullable<ApprovalPrompt["step"]>) => {
  const title = step.titles[step.index - 1];
  return `Step ${step.index} of ${step.count}${title === undefined ? "" : ` · ${title}`}`;
};

/**
 * What a screen reader should hear for a state. The banner draws no live region of its own: the surface that pins it
 * keeps one polite region mounted (empty) for as long as the terminal is shown and writes this text into it, so a
 * prompt appearing, and each change after it, is announced.
 */
export function approvalAnnouncement(prompt: ApprovalPrompt, state: ApprovalBannerState): string {
  switch (state.kind) {
    case "waiting": {
      const step = prompt.step === undefined ? "" : ` ${stepText(prompt.step)}.`;
      const options = prompt.options.map((option) => option.label).join(", ");
      return `${prompt.agent} ${prompt.asks}: ${prompt.command}.${step} ${prompt.multi ? "Check any of" : "Choose"}: ${options}.`;
    }
    case "sending":
      return `Checking the prompt is still on screen, then answering ${choiceLabel(prompt, state.choice)}.`;
    case "stale":
      return "The prompt went away. Nothing was sent.";
    case "answered":
      return `Answered ${state.label}: ${prompt.command}, ${state.where}.`;
    case "failed":
      return "The answer did not go through. Nothing was confirmed sent.";
    case "elsewhere":
      return `${state.where}.`;
    case "unknown":
      return `The answer may have reached ${prompt.agent}. Check the terminal before answering again.`;
  }
}

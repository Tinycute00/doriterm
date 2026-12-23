/**
 * A pending built-in question (issue #4657: it never reached the native composer at all), mirrored as the DSP
 * document's own `questions` kind so the user can see it, and turned back into the composer's text so the
 * documented `typed_message` answer path resolves it when the user sends it: neither the `ask-user:asked` bus event
 * nor the request object it carries has a published type, so every read here is defensive.
 */

export interface AskUserQuestionsNode {
  readonly id: string;
  readonly k: "questions";
  readonly p: Record<string, unknown>;
  readonly c: readonly never[];
}

export function askUserQuestions(request: Record<string, unknown>): Record<string, unknown>[] {
  const raw = request["questions"];
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.filter((each): each is Record<string, unknown> => typeof each === "object" && each !== null);
  }
  return typeof request["question"] === "string" || typeof request["header"] === "string" ? [request] : [];
}

export const askUserRequestId = (value: Record<string, unknown>): string => {
  const id = value["requestId"] ?? value["id"];
  return typeof id === "string" ? id : "";
};

export function askUserQuestionNode(id: string, request: Record<string, unknown>): AskUserQuestionsNode {
  const items = askUserQuestions(request).map((question, index) => {
    const rawId = question["id"];
    const header = typeof question["header"] === "string" ? question["header"] : "";
    const asked = typeof question["question"] === "string" ? question["question"] : "";
    const options = Array.isArray(question["options"]) ? question["options"] : [];
    return {
      id: typeof rawId === "string" && rawId !== "" ? rawId : `q${index}`,
      prompt: [header, asked].filter((part) => part !== "").join(" — "),
      choices: options
        .filter((option): option is Record<string, unknown> => typeof option === "object" && option !== null)
        .map((option) => {
          const label = typeof option["label"] === "string" ? option["label"] : "";
          return {
            value: label,
            label,
            detail: typeof option["description"] === "string" ? option["description"] : undefined,
          };
        })
        .filter((choice) => choice.value !== ""),
      multi: question["multiSelect"] === true,
    };
  });
  return {
    id,
    k: "questions",
    // No hint string here: Questions in kinds-chat.tsx only renders p["hint"] for variant "inline", not "list".
    p: { items, variant: "list" },
    c: [],
  };
}

/** The text a picked answer becomes in the composer: the user reviews it, then Enter sends it as the answer. */
export function askUserAnswerText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((each): each is string => typeof each === "string").join(", ");
  if (typeof value !== "object" || value === null) return "";
  return Object.values(value as Record<string, unknown>)
    .flatMap((each) => (Array.isArray(each) ? each : [each]))
    .filter((each): each is string => typeof each === "string")
    .join(", ");
}

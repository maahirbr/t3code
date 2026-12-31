export const HOME_HIDDEN_STORAGE_KEY = "mocha:home-hidden:v2";

/** Home starts as its core: Needs you, Quick Launch, Done, Running and the Clashes warning. */
export const STARTER_HIDDEN: ReadonlyArray<string> = [
  "suggested",
  "releases",
  "system",
  "projects",
  "gone-quiet",
  "activity",
  "planner",
  "receipt",
  "today",
  "apps",
  "vault",
  "links",
  "scratch",
  "mail",
];

export function isStarterSet(hidden: ReadonlyArray<string>): boolean {
  return (
    hidden.length === STARTER_HIDDEN.length && STARTER_HIDDEN.every((id) => hidden.includes(id))
  );
}

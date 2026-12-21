export const HOME_HIDDEN_STORAGE_KEY = "mocha:home-hidden:v1";

/** What a first visit leaves out: sections that need a feed, and ones with nothing in them yet. */
export const STARTER_HIDDEN = [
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
] as const;

export function isStarterSet(hidden: ReadonlyArray<string>): boolean {
  return (
    hidden.length === STARTER_HIDDEN.length && STARTER_HIDDEN.every((id) => hidden.includes(id))
  );
}

/**
 * Picks the sections Home opens with, once per browser. A browser that already holds any Mocha
 * setting showed every section until now, so it keeps them all.
 */
export function seedHomeSections(storage: Pick<Storage, "getItem" | "setItem" | "key" | "length">) {
  if (storage.getItem(HOME_HIDDEN_STORAGE_KEY) !== null) return;
  let used = false;
  for (let index = 0; index < storage.length && !used; index += 1) {
    used = storage.key(index)?.startsWith("mocha:") === true;
  }
  storage.setItem(HOME_HIDDEN_STORAGE_KEY, JSON.stringify(used ? [] : STARTER_HIDDEN));
}

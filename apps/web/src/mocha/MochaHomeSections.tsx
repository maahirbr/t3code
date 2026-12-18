import * as Schema from "effect/Schema";
import { msg, T, useMessages, Var } from "gt-react";

import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { demotedKinds, restoreKind, type SuggestionKind } from "./suggestions.logic";
import { useSuggestionPrefs } from "./useSuggestions";

const SECTIONS = [
  { id: "needs-you", label: msg("Needs you") },
  { id: "suggested", label: msg("Suggested") },
  { id: "projects", label: msg("Projects") },
  { id: "gone-quiet", label: msg("Gone quiet") },
  { id: "activity", label: msg("Activity grid") },
  { id: "planner", label: msg("Next 14 days") },
  { id: "receipt", label: msg("Weekly receipt") },
  { id: "today", label: msg("Today") },
  { id: "vault", label: msg("Vault") },
  { id: "links", label: msg("Links") },
  { id: "scratch", label: msg("Scratch") },
  { id: "mail", label: msg("Mail") },
] as const;
export type HomeSection = (typeof SECTIONS)[number]["id"];

const HIDDEN_STORAGE_KEY = "mocha:home-hidden:v1";
// Any string, so a section a later version adds or drops does not reset the rest.
const HiddenSchema = Schema.Array(Schema.String);
const NONE_HIDDEN: ReadonlyArray<string> = [];

/** Home mounts only what `shows`, so a hidden section also reads nothing. */
export function useHomeSections() {
  const [hidden, setHidden] = useLocalStorage(HIDDEN_STORAGE_KEY, NONE_HIDDEN, HiddenSchema);
  return {
    shows: (section: HomeSection) => !hidden.includes(section),
    setShown: (section: HomeSection, shown: boolean) =>
      setHidden((current) => {
        const others = current.filter((id) => id !== section);
        return shown ? others : [...others, section];
      }),
  };
}

const KIND_LABELS = {
  reminder: msg("Reminders"),
  calendar: msg("Calendar"),
  usage: msg("Usage"),
  brief: msg("Morning brief"),
  context: msg("Context"),
  mail: msg("Mail"),
  quiet: msg("Gone quiet"),
} as const satisfies Record<SuggestionKind, string>;

/** Suggestion kinds marked not useful twice. Picking one brings its rank back. */
function ShownLessOften({ now }: { readonly now: number }) {
  const m = useMessages();
  const locale = useFormattingLocale();
  const [prefs, setPrefs] = useSuggestionPrefs();
  const demoted = demotedKinds(prefs, now);
  if (demoted.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      <MenuGroup>
        <MenuGroupLabel>
          <T>Suggested less often</T>
        </MenuGroupLabel>
        {demoted.map(({ kind, until }) => (
          <MenuItem key={kind} onClick={() => setPrefs((current) => restoreKind(current, kind))}>
            <T>
              Reset <Var>{m(KIND_LABELS[kind])}</Var>
            </T>
            <MenuItemDetail>
              <T>
                until{" "}
                <Var>
                  {new Date(until).toLocaleDateString(locale, { day: "numeric", month: "short" })}
                </Var>
              </T>
            </MenuItemDetail>
          </MenuItem>
        ))}
      </MenuGroup>
    </>
  );
}

export function MochaSectionsMenu(props: {
  readonly sections: ReturnType<typeof useHomeSections>;
  readonly now: number;
  readonly className: string;
}) {
  const m = useMessages();
  return (
    <Menu>
      <MenuTrigger render={<button type="button" className={props.className} />}>
        <T>Sections</T>
      </MenuTrigger>
      <MenuPopup align="end">
        {SECTIONS.map(({ id, label }) => (
          <MenuCheckboxItem
            key={id}
            checked={props.sections.shows(id)}
            onCheckedChange={(shown) => props.sections.setShown(id, shown)}
          >
            {m(label)}
          </MenuCheckboxItem>
        ))}
        <ShownLessOften now={props.now} />
      </MenuPopup>
    </Menu>
  );
}

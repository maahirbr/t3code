import * as Schema from "effect/Schema";
import { msg, T, useMessages, Var } from "gt-react";
import type { ReactNode } from "react";

import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../components/ui/menu";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { HOME_HIDDEN_STORAGE_KEY, isStarterSet, STARTER_HIDDEN } from "./homeSections.logic";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import { demotedKinds, restoreKind, type SuggestionKind } from "./suggestions.logic";
import { useSuggestionPrefs } from "./useSuggestions";

const READY_SECTIONS = [
  { id: "needs-you", label: msg("Needs you") },
  { id: "suggested", label: msg("Suggested") },
  { id: "projects", label: msg("Projects") },
  { id: "gone-quiet", label: msg("Idle threads") },
  { id: "activity", label: msg("Activity grid") },
  { id: "receipt", label: msg("Last week") },
  { id: "apps", label: msg("Apps") },
  { id: "links", label: msg("Links") },
  { id: "scratch", label: msg("Scratch") },
  { id: "clashes", label: msg("Clashes") },
  { id: "system", label: msg({ context: "home section, the health of this computer" })`System` },
] as const;
const DATA_SECTIONS = [
  { id: "planner", label: msg("Next 14 days"), needs: msg("calendar feed") },
  { id: "today", label: msg("Today"), needs: msg("calendar feed or usage") },
  { id: "vault", label: msg("Vault"), needs: msg("Obsidian vault project") },
  { id: "mail", label: msg("Mail"), needs: msg("mail feed") },
  { id: "releases", label: msg("Failed releases"), needs: msg("GitHub feed") },
] as const;
export type HomeSection =
  | (typeof READY_SECTIONS)[number]["id"]
  | (typeof DATA_SECTIONS)[number]["id"];

const FEEDS_GUIDE_URL =
  "https://github.com/maahirbr/t3code/blob/mocha/MOCHA.md#optional-live-feeds";

// Any string, so a section a later version adds or drops does not reset the rest.
const HiddenSchema = Schema.Array(Schema.String);
const NONE_HIDDEN: ReadonlyArray<string> = [];

/** Home mounts only what `shows`, so a hidden section also reads nothing. */
export function useHomeSections() {
  const [hidden, setHidden] = useLocalStorage(
    HOME_HIDDEN_STORAGE_KEY,
    STARTER_HIDDEN,
    HiddenSchema,
  );
  return {
    shows: (section: HomeSection) => !hidden.includes(section),
    setShown: (section: HomeSection, shown: boolean) =>
      setHidden((current) => {
        const others = current.filter((id) => id !== section);
        return shown ? others : [...others, section];
      }),
    showAll: () => setHidden(NONE_HIDDEN),
    allShown: hidden.length === 0,
    showCoreOnly: () => setHidden(STARTER_HIDDEN),
    /** True until the person changes the sections a first visit opens with. */
    isStarter: isStarterSet(hidden),
  };
}
export type HomeSections = ReturnType<typeof useHomeSections>;

const KIND_LABELS = {
  reminder: msg("Reminders"),
  calendar: msg("Calendar"),
  usage: msg("Usage"),
  brief: msg("Morning brief"),
  context: msg("Context"),
  mail: msg("Mail"),
  quiet: msg("Idle threads"),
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

function SectionsMenuContent(props: { readonly sections: HomeSections; readonly now: number }) {
  const m = useMessages();
  const { sections } = props;
  const item = (id: HomeSection, children: ReactNode) => (
    <MenuCheckboxItem
      key={id}
      checked={sections.shows(id)}
      onCheckedChange={(shown) => sections.setShown(id, shown)}
    >
      {children}
    </MenuCheckboxItem>
  );
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Works with no setup</T>
        </MenuGroupLabel>
        {READY_SECTIONS.map(({ id, label }) => item(id, m(label)))}
      </MenuGroup>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Needs your data</T>
        </MenuGroupLabel>
        {DATA_SECTIONS.map(({ id, label, needs }) =>
          item(
            id,
            <span className="flex">
              {m(label)}
              <MenuItemDetail>{m(needs)}</MenuItemDetail>
            </span>,
          ),
        )}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem disabled={sections.allShown} onClick={sections.showAll}>
        <T>Show everything</T>
      </MenuItem>
      <MenuItem disabled={sections.isStarter} onClick={sections.showCoreOnly}>
        <T>Core only</T>
      </MenuItem>
      <MenuItem render={<a href={FEEDS_GUIDE_URL} target="_blank" rel="noreferrer" />}>
        <T>How to add your data</T>
      </MenuItem>
      <ShownLessOften now={props.now} />
    </>
  );
}

/** The Sections submenu of Home's More menu. */
export function MochaSectionsSubmenu(props: {
  readonly sections: HomeSections;
  readonly now: number;
}) {
  return (
    <MenuSub>
      <MenuSubTrigger>
        <T>Sections</T>
      </MenuSubTrigger>
      <MenuSubPopup>
        <SectionsMenuContent {...props} />
      </MenuSubPopup>
    </MenuSub>
  );
}

/**
 * The end of a first Home: what else it can show, and the menu that turns it on.
 * @public Nothing renders it; the tag keeps Knip from flagging it.
 */
export function MochaMoreSections(props: {
  readonly sections: HomeSections;
  readonly now: number;
}) {
  if (!props.sections.isStarter) return null;
  return (
    <p className={MOCHA_LABEL}>
      <T>
        More sections: projects, calendar, notes, links and mail. Turn them on in{" "}
        <Var>
          <Menu>
            <MenuTrigger render={<button type="button" className={MOCHA_LINK} />}>
              <T context="Home's menu of sections to show">Sections</T>
            </MenuTrigger>
            <MenuPopup align="start">
              <SectionsMenuContent {...props} />
            </MenuPopup>
          </Menu>
        </Var>
        .
      </T>
    </p>
  );
}

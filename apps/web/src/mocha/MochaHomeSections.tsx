import * as Schema from "effect/Schema";
import { msg, T, useMessages } from "gt-react";

import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { useLocalStorage } from "../hooks/useLocalStorage";

const SECTIONS = [
  { id: "needs-you", label: msg("Needs you") },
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

export function MochaSectionsMenu(props: {
  readonly sections: ReturnType<typeof useHomeSections>;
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
      </MenuPopup>
    </Menu>
  );
}

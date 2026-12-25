import { suggestPrefix } from "@trendsetter/core";
import { useContext, useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { ComboBox, ComboBoxStateContext, Input, Label, ListBox, ListBoxItem, Popover } from "react-aria-components";
import { COPY } from "../copy";
import type { Notice } from "../game/reducer";
import { loadShard } from "../shards";
import { filterShard, type Suggestion } from "../suggest";

interface Props {
  onSubmit: (input: string) => void;
  onEdit: () => void;
  notice: Notice | null;
  pending: boolean;
  guessed: ReadonlySet<string>;
  autoFocus: boolean;
}

const NOTICE: Record<Notice, string> = {
  not_found: COPY.notFound,
  already_guessed: COPY.alreadyGuessed,
  network: COPY.network,
};

/**
 * Free text with suggestions from the static shard for the first two normalized characters.
 * Remounted (by key) after each scored guess, which clears it.
 */
export function GuessInput({ onSubmit, onEdit, notice, pending, guessed, autoFocus }: Props) {
  const [value, setValue] = useState("");
  const [shard, setShard] = useState<{ prefix: string; entries: Suggestion[] } | null>(null);
  const prefix = suggestPrefix(value);
  const noteId = useId();

  useEffect(() => {
    if (!prefix) return;
    let live = true;
    void loadShard(prefix).then((entries) => live && setShard({ prefix, entries }));
    return () => {
      live = false;
    };
  }, [prefix]);

  const items = useMemo(
    () => (prefix && shard?.prefix === prefix ? filterShard(shard.entries, value, guessed) : []),
    [prefix, shard, value, guessed],
  );

  const submit = () => {
    if (!pending && value.trim()) onSubmit(value.trim());
  };

  // React Aria keeps Enter from submitting while the list is open. With no option active,
  // Enter means "guess what I typed", so submit here instead of needing a second press.
  const onKeyDownCapture = (e: KeyboardEvent<HTMLFormElement>) => {
    const input = e.target;
    if (e.key !== "Enter" || !(input instanceof HTMLInputElement)) return;
    if (input.getAttribute("aria-expanded") === "true" && !input.getAttribute("aria-activedescendant")) {
      e.preventDefault();
      e.stopPropagation();
      submit();
    }
  };

  return (
    <form
      className="entry"
      onKeyDownCapture={onKeyDownCapture}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ComboBox
        className="combo"
        aria-describedby={noteId}
        items={items}
        inputValue={value}
        onInputChange={(v) => {
          setValue(v);
          if (notice) onEdit();
        }}
        allowsCustomValue
        menuTrigger="input"
      >
        <OpenOnLoad shard={shard} hasItems={items.length > 0} />
        <Label className="sr">your guess</Label>
        <Input placeholder="type a guess" autoComplete="off" spellCheck={false} autoFocus={autoFocus} />
        <Popover className="suggest" placement="top start" offset={8} isNonModal>
          <ListBox<Suggestion> className="suggest-list">
            {(s) => (
              <ListBoxItem id={s.title} textValue={s.title} className="suggest-item">
                {s.title}
              </ListBoxItem>
            )}
          </ListBox>
        </Popover>
      </ComboBox>
      <button className="go" type="submit" aria-disabled={pending}>
        guess
      </button>
      <p className="note" id={noteId} role="status">
        {notice ? NOTICE[notice] : ""}
      </p>
    </form>
  );
}

/**
 * React Aria opens the list when the input changes and there are items. A shard arrives just after
 * the keystroke that asked for it, so open the list then, if the input still has focus.
 */
function OpenOnLoad({ shard, hasItems }: { shard: unknown; hasItems: boolean }) {
  const state = useContext(ComboBoxStateContext);
  useEffect(() => {
    // Only when a shard arrives, not on every state change, so Escape keeps the list closed.
    if (state && hasItems && state.isFocused && !state.isOpen) state.open(null, "input");
  }, [shard]); // oxlint-disable-line react-hooks/exhaustive-deps
  return null;
}

import { normalize, suggestLeaf, suggestPrefix, type ResolveResponse } from "@trendsetter/core";
import { useContext, useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { ComboBox, ComboBoxStateContext, Input, Label, ListBox, ListBoxItem, Popover } from "react-aria-components";
import { COPY } from "../copy";
import type { Notice } from "../game/reducer";
import { loadIndex, loadList, loadShard } from "../shards";
import { filterShard, type Suggestion } from "../suggest";

interface Props {
  onSubmit: (input: string) => void;
  onEdit: () => void;
  /** What the text counts as, asked before a guess that isn't an exact title. */
  resolve: (input: string) => Promise<ResolveResponse>;
  onReject: (notice: Notice) => void;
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

interface Source {
  /** "s" popular two-character file, "a" complete list. */
  kind: "s" | "a";
  /** Normalized prefix the file covers. */
  prefix: string;
}

/**
 * Free text with suggestions: the popular file for the first two characters, then the complete list once the
 * typed text reaches a prefix that has one. A guess that isn't an exact title is resolved first and shown as
 * `typed → Title`; a second Enter confirms it. Remounted (by key) after each scored guess, which clears it.
 */
export function GuessInput({ onSubmit, onEdit, resolve, onReject, notice, pending, guessed, autoFocus }: Props) {
  const [value, setValue] = useState("");
  const [file, setFile] = useState<{ source: Source; entries: Suggestion[] } | null>(null);
  const [leaves, setLeaves] = useState<ReadonlySet<string> | null>(null);
  const [confirm, setConfirm] = useState<{ value: string; title: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const key = useMemo(() => normalize(value), [value]);
  const prefix = suggestPrefix(key);
  const noteId = useId();

  const leaf = prefix && leaves ? suggestLeaf(key, leaves) : null;
  const source: Source | null = leaf !== null ? { kind: "a", prefix: leaf } : prefix ? { kind: "s", prefix } : null;
  const sourceId = source ? `${source.kind}:${source.prefix}` : null;

  // The index is fetched with the first file, once.
  useEffect(() => {
    if (!prefix || leaves) return;
    let live = true;
    void loadIndex().then((set) => live && setLeaves(set));
    return () => {
      live = false;
    };
  }, [prefix, leaves]);

  useEffect(() => {
    if (!source) return;
    let live = true;
    const load = source.kind === "a" ? loadList : loadShard;
    void load(source.prefix).then((entries) => live && setFile({ source, entries }));
    return () => {
      live = false;
    };
  }, [sourceId]); // oxlint-disable-line react-hooks/exhaustive-deps

  // Until the right file arrives, the last one still filters correctly if it covers what's typed.
  const items = useMemo(
    () => (prefix && file && key.startsWith(file.source.prefix) ? filterShard(file.entries, value, guessed) : []),
    [prefix, file, key, value, guessed],
  );

  const submit = () => {
    const v = value.trim();
    if (pending || checking || !v) return;
    if (confirm?.value === v) {
      onSubmit(v);
      return;
    }
    // An exact title (typed, or picked from the list) needs no question.
    const k = normalize(v);
    if (file?.entries.some((e) => e.key === k)) {
      onSubmit(v);
      return;
    }
    setChecking(true);
    resolve(v)
      .then(
        (r) => {
          if (r.status === "not_found") onReject("not_found");
          else if (normalize(r.title) === k) onSubmit(v);
          else if (guessed.has(r.title)) onReject("already_guessed");
          else setConfirm({ value: v, title: r.title });
        },
        () => onReject("network"),
      )
      .finally(() => setChecking(false));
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
          if (confirm && v.trim() !== confirm.value) setConfirm(null);
          if (notice) onEdit();
        }}
        allowsCustomValue
        menuTrigger="input"
      >
        <OpenOnLoad shard={file} hasItems={items.length > 0} />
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
      <button className="go" type="submit" aria-disabled={pending || checking}>
        guess
      </button>
      <p className={confirm ? "note ask" : "note"} id={noteId} role="status">
        {confirm ? (
          <>
            <span className="dim">{confirm.value} →</span> {confirm.title}. {COPY.confirmGuess}
          </>
        ) : notice ? (
          NOTICE[notice]
        ) : (
          ""
        )}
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

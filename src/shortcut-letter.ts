import type { KeyInput } from "./keyboard.js";

// Use the physical key when available, with two-set jamo as a fallback.
const twoSet = [..."ㅁㅠㅊㅇㄷㄹㅎㅗㅑㅓㅏㅣㅡㅜㅐㅔㅂㄱㄴㅅㅕㅍㅈㅌㅛㅋ"].map(key => key.normalize("NFKC"));
const shifted = [..."ㅃㅉㄸㄲㅆㅒㅖ"].map(key => key.normalize("NFKC"));
const shiftedKeys = "qwertop";

export function shortcutLetter(e: Pick<KeyboardEvent, "key" | "code">) {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  if (e.key.length === 1 && e.key.charCodeAt(0) >= 0x1100) {
    const jamo = e.key.normalize("NFKC");
    const index = twoSet.indexOf(jamo);
    if (index >= 0) return String.fromCharCode(97 + index);
    const shiftedIndex = shifted.indexOf(jamo);
    if (shiftedIndex >= 0) return shiftedKeys[shiftedIndex];
  }
  return e.key.toLowerCase();
}

export function isProcessKey(e: Pick<KeyInput, "key" | "keyCode">) {
  return e.keyCode === 229 || e.key === "Process";
}

const physicalCommand = /^(Arrow(Left|Right|Up|Down)|Page(Up|Down)|F([1-9]|1[0-2])|Backspace|Delete|Insert|Home|End|Tab|Escape|Enter|ContextMenu|Numpad(Add|Subtract))$/;
const punctuation: Readonly<Record<string, string>> = {Space: " ", Minus: "-", BracketLeft: "[", BracketRight: "]",
  Backquote: "`", Semicolon: ";"};

export function normalizeProcessShortcut(e: KeyInput, allowPlain = false): KeyInput {
  if (e.isComposing || e.altGraph || !isProcessKey(e)) return e;
  if (physicalCommand.test(e.code)) return {...e, key: e.code, keyCode: 0};
  if (!(allowPlain || e.ctrlKey || e.metaKey || e.altKey)) return e;
  const letter = /^Key([A-Z])$|^Digit([0-9])$/.exec(e.code);
  const fallback = !e.code && shortcutLetter(e);
  const key = letter ? (letter[1] ?? letter[2]).toLowerCase()
    : Object.hasOwn(punctuation, e.code) ? punctuation[e.code]
    : fallback && /^[a-z0-9]$/.test(fallback) ? fallback : "";
  return key ? {...e, key, keyCode: 0} : e;
}

export function shortcutKeyInput(e: KeyboardEvent, allowPlain = false) {
  const {key, code, ctrlKey, metaKey, altKey, shiftKey, isComposing, keyCode} = e;
  return normalizeProcessShortcut({key, code, ctrlKey, metaKey, altKey, shiftKey, isComposing, keyCode,
    altGraph: e.getModifierState("AltGraph")}, allowPlain);
}

export function commandSelection(kind: string) {
  return kind === "cells" || kind === "table" || kind === "object" || kind === "objects";
}

// Earlier UI listeners share the input receiver's focus and preedit boundary.
export function afterShortcutRelease(input: HTMLElement, key: KeyboardEvent, run: () => void) {
  if (!isProcessKey(key) || key.target !== input) { run(); return; }
  input.dispatchEvent(new CustomEvent("rhwp:shortcut-after-release", {detail: {key, run}}));
}

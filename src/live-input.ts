import type { Interaction } from './interaction.js';

// Register only once. The same input and history survive the switch from a
// personal document to a room, back to personal editing or to a new room.
// Query composition on the current bridge on each event.
export function installLiveInput(
  editor: Interaction,
  input: HTMLTextAreaElement,
  composing: () => boolean,
  held: () => boolean,
) {
  // Commit the OS preedit through native focus change, never synthesize text.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (
        editor.liveText &&
        e.isTrusted &&
        e.button === 0 &&
        composing() &&
        e.target instanceof Element &&
        e.target.closest('#pages,#co-review')
      )
        input.blur();
    },
    true,
  );
  // Some IBus paths deliver Process/Control before cancelling preedit and
  // forwarding the shortcut. End that native composition before dispatch so
  // paste and Undo see the last Hangul syllable exactly once.
  let echo = '';
  const endEcho = () => {
    echo = '';
  };
  for (const event of ['pointerdown', 'keyup', 'compositionstart', 'paste'])
    window.addEventListener(event, endEcho, true);
  window.addEventListener(
    'keydown',
    (e) => {
      endEcho();
      if (
        !editor.liveText ||
        !e.isTrusted ||
        e.target !== input ||
        !composing() ||
        e.repeat ||
        e.keyCode !== 229 ||
        !e.ctrlKey ||
        !/^Control(Left|Right)$/.test(e.code)
      )
        return;
      const committed = (event: CompositionEvent) => {
        if (event.isTrusted) echo = event.data;
      };
      input.addEventListener('compositionend', committed, true);
      try {
        input.blur();
      } finally {
        input.removeEventListener('compositionend', committed, true);
      }
      input.focus({ preventScroll: true });
    },
    true,
  );
  // IBus may echo a native blur commit as a separate insertText before
  // forwarding the same modifier. Consume only that immediate, exact echo.
  const onEcho = (event: Event) => {
    if (!echo || event.target !== input) return;
    const e = event as InputEvent;
    const matches = e.isTrusted && !e.isComposing && e.inputType === 'insertText' && e.data === echo;
    if (!matches) {
      endEcho();
      return;
    }
    if (e.type === 'beforeinput' && !e.cancelable) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    endEcho();
    if (e.type === 'input') input.value = '';
  };
  window.addEventListener('beforeinput', onEcho, true);
  window.addEventListener('input', onEcho, true);
  // Ctrl+V, the context menu and the toolbar all use the standard clipboard
  // planner. Let it decide on Markdown, HTML, fragments and explicit text.
  window.addEventListener(
    'paste',
    (e) => {
      if (!editor.liveText || e.target !== input) return;
      if (composing()) input.blur();
      if (composing() || held()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      editor.history.endTypingRun();
      input.focus({ preventScroll: true });
    },
    true,
  );
}

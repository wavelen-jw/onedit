import { requestEditorSubmit, bindEmbeddedEditorForms } from "./local-form-action.js";
/** Focus handoff only. Each popup still owns validation, cancellation and its command. */
const blocked = new WeakMap<Document, () => boolean>();
const captureReturnOwner = new WeakMap<Document, () => (() => boolean)>();
const pendingReturns = new WeakMap<Document, {
  input: HTMLTextAreaElement;
  origin: Element;
  stillCurrent: () => boolean;
}>();
const cancelPolicy = new WeakMap<HTMLDialogElement, boolean>();
// Only a handoff past an await needs a ticket. A new interaction cancels it
// even when focus subsequently returns to the same element.
const deferredHandoffs = new WeakMap<Document, symbol>();
const composing = new WeakSet<HTMLDialogElement>();
const openers = new WeakMap<HTMLDialogElement, Element | null>();
const utilityReturns = new WeakMap<HTMLDialogElement, {launcher: HTMLElement | null; menu: HTMLElement | null}>();
type DismissKey = Readonly<{dialog: HTMLDialogElement; key: string; code: string; location: number}>;
const keyboardHandoffs = new WeakMap<Document, {pending?: DismissKey; dismissed?: DismissKey}>();
const matchesKey = (key: DismissKey | undefined, event: KeyboardEvent) =>
  key?.key === event.key && key.code === event.code && key.location === event.location;
const keyboardForms = new WeakSet<HTMLFormElement>();
const navigationBindings = new WeakMap<HTMLFormElement, AbortController>();

type DialogTabOptions = { checkedRadioOnly?: boolean };
export function wrapDialogTab(event: KeyboardEvent, dialog: HTMLDialogElement, options?: DialogTabOptions) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.altKey || event.ctrlKey || event.metaKey || !dialog.open) return;
  const controls = [...dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, a[href]')]
    .filter(control => control.tabIndex >= 0 && !control.matches(':disabled') &&
      !(options?.checkedRadioOnly && control.matches('input[type="radio"]:not(:checked)')) &&
      !control.closest('[hidden], [inert]') && control.getClientRects().length > 0 &&
      dialog.ownerDocument.defaultView?.getComputedStyle(control).visibility === 'visible');
  if (!controls.length) return;
  const active = dialog.ownerDocument.activeElement;
  const edge = controls[event.shiftKey ? 0 : controls.length - 1];
  if (active !== edge) return;
  event.preventDefault();
  controls[event.shiftKey ? controls.length - 1 : 0].focus();
}

export function bindModalNavigation(form: HTMLFormElement, dialog: HTMLDialogElement, options?: DialogTabOptions) {
  navigationBindings.get(form)?.abort();
  const life = new AbortController();
  navigationBindings.set(form, life);
  form.addEventListener('keydown', event => {
    event.stopPropagation();
    if (dialog.open && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        !event.defaultPrevented && !event.isComposing && event.keyCode !== 229 &&
        !composing.has(dialog) && /^Key[A-Z]$/.test(event.code)) {
      const shortcut = 'Alt+' + event.code.slice(3);
      const control = form.querySelector<HTMLButtonElement | HTMLInputElement>(`:is(button,input)[aria-keyshortcuts="${shortcut}"]:enabled`);
      if (control && control.getClientRects().length && !control.closest('[hidden], [inert]')) {
        event.preventDefault();
        if (!event.repeat) {
          control.focus();
          if (control instanceof HTMLInputElement && control.type === 'number') control.select();
          else control.click();
        }
        return;
      }
    }
    if (!composing.has(dialog)) wrapDialogTab(event, dialog, options);
  }, {signal: life.signal});
}

/** A single-line draft field's Enter submits the modal, not its native text editor. */
export function bindEditorDialogFormSubmit(form: HTMLFormElement | null) {
  if (!form || keyboardForms.has(form)) return;
  const dialog = form.closest('dialog'), win = form.ownerDocument.defaultView;
  if (!dialog || !win) return;
  keyboardForms.add(form);
  form.addEventListener('keydown', event => {
    const field = event.target;
    if (!dialog.open || !event.isTrusted || !event.cancelable || event.defaultPrevented ||
        event.key !== 'Enter' || event.repeat || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || composing.has(dialog) ||
        !(field instanceof win.HTMLInputElement) || field.form !== form || form.ownerDocument.activeElement !== field ||
        !['text', 'number', 'search'].includes(field.type) || field.readOnly || field.disabled) return;
    // Use the same submitter, native constraint validation and existing form
    // handler. Consume the text control default before a synchronous close can
    // change the input owner. Selects, IME and button activation remain native.
    const submitter = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!submitter || submitter.form !== form || submitter.matches(':disabled')) return;
    event.preventDefault();
    event.stopPropagation();
    requestEditorSubmit(form, submitter);
  });
}

export function bindEditorPopupFocus(doc: Document, unavailable: () => boolean,
    captureOwner?: () => (() => boolean)) {
  blocked.set(doc, unavailable);
  if (captureOwner) captureReturnOwner.set(doc, captureOwner);
  const win = doc.defaultView;
  if (!win || keyboardHandoffs.has(doc)) return;
  const keys: {pending?: DismissKey; dismissed?: DismissKey} = {};
  keyboardHandoffs.set(doc, keys);
  bindEmbeddedEditorForms(doc);
  doc.addEventListener('keydown', event => {
    if (!event.isTrusted) return;
    deferredHandoffs.delete(doc);
    pendingReturns.delete(doc);
    if (event.isComposing || event.keyCode === 229) {
      keys.pending = undefined;
      return;
    }
    if (event.repeat) {
      const input = doc.getElementById('input');
      if (matchesKey(keys.dismissed, event) && event.target === input &&
          doc.activeElement === input && !doc.querySelector('dialog[open]')) {
        // This physical press already dismissed the dialog. A held repeat
        // must not become a new paragraph or editor Escape after handoff.
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (matchesKey(keys.dismissed, event)) keys.dismissed = undefined;
    keys.pending = undefined;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    const dialog = event.target instanceof win.Element ? event.target.closest('dialog[open]') : null;
    if (dialog instanceof win.HTMLDialogElement && cancelPolicy.has(dialog) && !composing.has(dialog))
      keys.pending = {dialog, key: event.key, code: event.code, location: event.location};
  }, true);
  win.addEventListener('keyup', event => {
    if (!event.isTrusted) return;
    if (matchesKey(keys.pending, event)) keys.pending = undefined;
    if (matchesKey(keys.dismissed, event)) keys.dismissed = undefined;
  }, true);
  doc.addEventListener('pointerdown', event => {
    if (event.isTrusted) {
      deferredHandoffs.delete(doc);
      keys.pending = undefined;
      pendingReturns.delete(doc);
    }
  }, true);
  doc.addEventListener('focusin', event => {
    deferredHandoffs.delete(doc);
    const pending = pendingReturns.get(doc);
    if (pending && event.target !== pending.origin) pendingReturns.delete(doc);
  }, true);
  win.addEventListener('focus', event => {
    if (!event.isTrusted || event.target !== win) return;
    const pending = pendingReturns.get(doc);
    pendingReturns.delete(doc);
    if (pending && !doc.hidden && doc.activeElement === pending.origin &&
        editorInput(doc) === pending.input && pending.stillCurrent()) focusEditorAfterPopup(doc);
  });
  win.addEventListener('pagehide', () => pendingReturns.delete(doc));
  const release = () => { keys.pending = keys.dismissed = undefined; deferredHandoffs.delete(doc); };
  win.addEventListener('blur', release);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) release(); });
}

/** Keep the current dialog control focused until a real mouse dismissal. */
export function keepDialogFieldFocus(dialog: HTMLDialogElement, button: HTMLButtonElement, allowed: () => boolean) {
  const life = new AbortController();
  const options = {signal: life.signal};
  let pressed = false;
  button.addEventListener('pointerdown', event => {
    pressed = event.isTrusted && event.isPrimary && event.pointerType === 'mouse' && event.button === 0;
  }, options);
  button.addEventListener('pointercancel', () => { pressed = false; }, options);
  button.addEventListener('mousedown', event => {
    const mouse = pressed;
    pressed = false;
    const active = dialog.ownerDocument.activeElement;
    if (mouse && event.isTrusted && event.button === 0 && event.cancelable && dialog.open &&
        !button.disabled && active !== button && dialog.contains(active) &&
        !composing.has(dialog) && allowed()) event.preventDefault();
  }, options);
  return () => life.abort();
}

function editorInput(doc: Document) {
  const win = doc.defaultView;
  const input = doc.getElementById('input');
  if (win && input instanceof win.HTMLTextAreaElement && input.isConnected && !input.disabled &&
      !input.closest('[inert]')) return input;
}

// A trusted canvas pointer can be the first action inside an iframe.
// Its default mousedown focus is suppressed to keep the object selection.
// Only this synchronous pointer handoff can acquire focus from the host.
// Popup close, async cleanup and background redraws cannot acquire it.
export function acquireEditorPointerFocus(doc: Document, event: PointerEvent) {
  if (doc.hasFocus() || doc.hidden || !event.isTrusted || !event.isPrimary ||
      event.type !== 'pointerdown' || event.button !== 0 || !event.defaultPrevented ||
      !(event.target instanceof Element) || event.target.ownerDocument !== doc ||
      !event.target.closest('#pages .page') || blocked.get(doc)?.() ||
      doc.querySelector('dialog[open]')) return;
  editorInput(doc)?.focus({preventScroll: true});
}

export function focusEditorAfterPopup(doc: Document) {
  if (!doc.hasFocus() || blocked.get(doc)?.() || doc.querySelector('dialog[open]')) return;
  const input = editorInput(doc);
  if (input && doc.activeElement !== input)
    input.focus({preventScroll: true});
}

export function closeEditorDialog(dialog: HTMLDialogElement, returnToEditor = true, value?: string) {
  if (!dialog.open) return;
  const doc = dialog.ownerDocument;
  deferredHandoffs.delete(doc);
  pendingReturns.delete(doc);
  const active = doc.activeElement;
  const input = doc.getElementById('input');
  const opener = openers.get(dialog);
  const utility = utilityReturns.get(dialog);
  utilityReturns.delete(dialog);
  const wasOwned = active === doc.body || dialog.contains(active) || active === input;
  const wasComposing = composing.has(dialog);
  if (value === undefined) dialog.close(); else dialog.close(value);
  const after = doc.activeElement;
  const keys = keyboardHandoffs.get(doc);
  if (keys?.pending?.dialog === dialog) {
    if (!utility && returnToEditor && wasOwned && !wasComposing) keys.dismissed = keys.pending;
    keys.pending = undefined;
  }
  // This is the synchronous handoff. Queued close listeners may clean up
  // their draft, but must not take focus from a later user action.
  // Native close can restore the opener, but a new focus owner established
  // during that transition is not part of this dialog's handoff.
  if (!wasOwned || wasComposing || !after ||
      !(after === doc.body || after === opener || after === input || dialog.contains(after))) return;
  if (utility) {
    if (!doc.hasFocus() || doc.querySelector('dialog[open]')) return;
    for (const target of [utility.launcher, utility.menu]) {
      if (target?.isConnected && !target.closest('[inert], [hidden], [aria-hidden="true"]') &&
          !target.matches(':disabled, [aria-disabled="true"]') && target.getClientRects().length &&
          doc.defaultView?.getComputedStyle(target).visibility === 'visible') {
        if (doc.activeElement !== target) target.focus({preventScroll: true});
        if (doc.activeElement === target) return;
      }
    }
    focusEditorAfterPopup(doc);
    return;
  }
  if (!returnToEditor) return;
  if (doc.hasFocus()) {
    focusEditorAfterPopup(doc);
  } else if (after !== input && (after === doc.body || after === opener) &&
      !blocked.get(doc)?.() && !doc.querySelector('dialog[open]')) {
    // A background close cannot focus the editor. Keep this handoff only
    // until the window returns, and only for the same document and selection.
    const stillCurrent = captureReturnOwner.get(doc)?.();
    const liveInput = editorInput(doc);
    if (stillCurrent && liveInput === input && liveInput)
      pendingReturns.set(doc, {input: liveInput, origin: after, stillCurrent});
  }
}

/** Close synchronously without taking the editor focus until an asynchronous
 * action has finished. This is focus ownership only, never an edit permission. */
export function closeForDialogAction(dialog: HTMLDialogElement): () => boolean {
  const doc = dialog.ownerDocument, opener = openers.get(dialog);
  if (!dialog.open) return () => false;
  const activeIME = composing.has(dialog);
  closeEditorDialog(dialog, false);
  if (activeIME) return () => false;
  const origin = doc.activeElement;
  if (dialog.open || !origin || !(origin === doc.body || origin === opener || origin === editorInput(doc)) ||
      !doc.hasFocus() || doc.querySelector("dialog[open]")) return () => false;
  const token = Symbol();
  deferredHandoffs.set(doc, token);
  return () => deferredHandoffs.get(doc) === token && doc.activeElement === origin &&
    doc.hasFocus() && !doc.querySelector("dialog[open]");
}

/** A command in a dismissed menu returns to document editing. A persistent
 * launcher (e.g. a toolbar button) still owns focus when its dialog closes. */
export function showUtilityDialog(dialog: HTMLDialogElement, launcher: HTMLElement | null) {
  if (!dialog.open) {
    const parent = launcher?.closest<HTMLDetailsElement>('#main-menu > details');
    if (parent && !parent.open && editorInput(dialog.ownerDocument)) {
      return showDocumentEditingDialog(dialog);
    }
    const menu = parent?.querySelector<HTMLElement>(':scope > summary') ?? null;
    utilityReturns.set(dialog, {launcher, menu});
  }
  showEditorDialog(dialog, false);
}

/** Return from a document-editing dialog through the editor's non-text viewport. */
export function showDocumentEditingDialog(dialog: HTMLDialogElement, ownsClipboardWork = false) {
  const doc = dialog.ownerDocument;
  const input = editorInput(doc), viewport = doc.getElementById('viewport');
  if (!dialog.open && dialog.isConnected && doc.hasFocus() && input &&
      doc.activeElement === input && (ownsClipboardWork || !blocked.get(doc)?.()) && !doc.querySelector('dialog[open]') &&
      viewport === input.parentElement && viewport?.getAttribute('tabindex') === '-1') {
    // showModal records the focused element. A keyboard launch from #input
    // must not hand the live text host back to native dialog.close(): that can
    // report DOM focus without restoring the browser's text input. Park focus
    // on the owning viewport so the usual explicit close handoff owns entry.
    viewport.focus({preventScroll: true});
  }
  showEditorDialog(dialog);
}

export function showEditorDialog(dialog: HTMLDialogElement, returnOnCancel = true) {
  deferredHandoffs.delete(dialog.ownerDocument);
  pendingReturns.delete(dialog.ownerDocument);
  if (!cancelPolicy.has(dialog)) {
    dialog.addEventListener('compositionstart', () => composing.add(dialog), true);
    dialog.addEventListener('compositionend', () => composing.delete(dialog), true);
    // Existing owner cancel listeners are registered first and may veto or
    // perform their own cancellation. Adopt only the remaining native Escape.
    dialog.addEventListener('cancel', event => {
      if (event.defaultPrevented || !dialog.open) return;
      event.preventDefault();
      if (!composing.has(dialog)) closeEditorDialog(dialog, cancelPolicy.get(dialog));
    });
  }
  cancelPolicy.set(dialog, returnOnCancel);
  if (!dialog.open) {
    composing.delete(dialog);
    openers.set(dialog, dialog.ownerDocument.activeElement);
  }
  dialog.classList.toggle("compact-dialog", dialog.id !== "slash-menu");
  const opening = !dialog.open;
  dialog.showModal();
  // Cross-origin frames cannot request HTML autofocus when controls mount.
  // Choose the intended action only on open, in the active document.
  if (opening && dialog.ownerDocument.hasFocus()) {
    const target = dialog.querySelector<HTMLElement>('[data-dialog-initial]:not(:disabled):not([hidden])');
    if (target && target !== dialog.ownerDocument.activeElement && target.getClientRects().length)
      target.focus({preventScroll: true});
  }
}

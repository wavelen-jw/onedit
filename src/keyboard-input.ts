import {keyboardCaretReveal, endContextHeights} from './caret-reveal.js';
import {recordDiagnosticCommand} from "./diagnostics/runtime.js";
import { openEditorSearch } from "./integration/a-search.js";
import { ResizeKeyHold } from "./resize-key-hold.js";
import { recordUsageShortcut } from "./feature-usage.js";
import { routeKey } from "./keyboard.js";
import { editorSequencePrefix, editorSequenceSuffix, modifierKey, sequenceKey,
  type EditorKeySequence } from "./editor-key-sequence.js";
import { viewSequenceAction } from "./view-sequence.js";
import { hancomColorKeys } from "./hancom-key-links.js";
import { sameEditTarget } from "./edit-target.js";
import { textboxInsertReason } from "./shapes.js";
import { lowerMenuCommand } from "./menu-command-lowering.js";
import { runHistory } from "./command-state-integration.js";
import { formatMenuState } from "./integration/a-format-menu.js";
import { pageScale, viewportPoint } from "./integration/a-view-menu.js";
import { isWindowsScreenStep, shortcutPlatform } from "./hancom-web-shortcuts.js";
import { afterShortcutRelease, commandSelection, isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import type { Interaction } from "./interaction.js";
import type { F5Epoch } from "./f5-render-transaction.js";
import type { RhwpAdapter } from "./adapter.js";
import type { FileLifecycle } from "./file-lifecycle.js";
import type { FormatKind } from "./formatting.js";
import type { mountMenuSettings } from "./menu-settings.js";
import type { mountHeaderFooter } from "./header-footer-ui.js";

type KeyboardInputContext = {
  input: HTMLTextAreaElement; pages: HTMLElement; viewport: HTMLElement; dialog: HTMLDialogElement;
  document: Document; window: Window; editor: Interaction; adapter: RhwpAdapter; files: FileLifecycle;
  readonly composing: boolean; readonly clipboardBusy: boolean;
  confirmAdjacentObjectDelete: (backward: boolean, repeat?: boolean) => boolean;
  confirmLineEndDelete: (repeat: boolean) => boolean;
  readonly f5ReadEpoch?: () => F5Epoch | undefined;
  readonly menuSettings: ReturnType<typeof mountMenuSettings> | undefined;
  readonly headerFooter: ReturnType<typeof mountHeaderFooter> | undefined;
  $: (id: string) => HTMLElement; render: () => void; focus: () => void; revealCursor: () => void;
  safe: (action: () => void, visibleBodyEdit?: boolean, resizing?: boolean) => boolean | undefined;
  updateView: (action: () => void, afterF5?: () => void, trustedF5?: boolean) => void; format: (target: FormatKind) => void;
  save: (as?: boolean) => Promise<void>;
  clipboardAction: (kind: "copy" | "cut" | "paste" | "paste-text") => Promise<void>;
};

// Prefixes and held-key admission are private to this one existing receiver.
export function mountKeyboardInput(context: KeyboardInputContext) {
  const {input, pages, viewport, dialog, document, window, editor, adapter, files, $, render, focus, revealCursor, safe, updateView, format, save, clipboardAction} = context;
  const checkCaret = keyboardCaretReveal(viewport,pages);
  const ownsCaret = (selection:Interaction['selection']) => editor.selection===selection &&
    !files.busy && !dialog.open && document.activeElement===input && !adapter.transientEdit;
  const platform = shortcutPlatform();
  const nativeWindows = platform === 'windows';
  // The desktop screen move keeps 20 document pixels of the previous view
  // at 100%. The overlap scales with document zoom, independently of the caret.
  const screenPageOverlap = 20;
  let screenAnchor: {owner:string; scrollTop:number; height:number; scale:number; y:number} | undefined;
  const screenOwner = () => JSON.stringify([adapter.documentId, adapter.revision, editor.selection]);
  function moveScreen(down: boolean) {
    const s = editor.selection;
    if (s.kind !== 'caret' || editor.block) return;
    const cell = s.focus.kind === 'cell';
    const cursor = editor.cursorRect();
    const paper = pages.querySelector<HTMLElement>(`.page[data-page="${cursor.pageIndex}"]`);
    if (!paper) return cell ? 'cell' : undefined;
    const {x, y, scale} = viewportPoint(paper, viewport, cursor.x, cursor.y);
    const height = viewport.clientHeight;
    const scrollTop = viewport.scrollTop;
    const overlap = screenPageOverlap * scale;
    if (height <= overlap) return cell ? 'cell' : undefined;
    const delta = (height - overlap) * (down ? 1 : -1);
    const nextScroll = Math.max(0, Math.min(viewport.scrollHeight - height, scrollTop + delta));
    const targetY = screenAnchor && screenAnchor.owner === screenOwner() &&
      screenAnchor.scrollTop === scrollTop && screenAnchor.height === height && screenAnchor.scale === scale
      ? screenAnchor.y : Math.max(0, Math.min(height, y - scrollTop + cursor.height * scale / 2));
    const viewTop = viewport.getBoundingClientRect().top + viewport.clientTop;
    const viewLeft = viewport.getBoundingClientRect().left + viewport.clientLeft - viewport.scrollLeft;
    const bounds = Array.from(pages.querySelectorAll<HTMLElement>('.page[data-page]')).flatMap(page => {
      const rect = page.getBoundingClientRect();
      const top = rect.top - viewTop + scrollTop - nextScroll;
      if (rect.width <= 0) return [];
      return [{page:Number(page.dataset.page), top, height:rect.height,
        left:rect.left-viewLeft, right:rect.right-viewLeft, scale:pageScale(page, rect)}];
    });
    if (cell) {
      // Use the existing caret reveal after a move inside the cell. Scrolling
      // to the hypothetical screen could put that cell outside the viewport.
      editor.screenCellPage(down, targetY, height, bounds, nextScroll === 0);
      return 'cell';
    }
    if (!editor.screenPage(targetY, x, bounds)) return;
    viewport.scrollTop = nextScroll;
    screenAnchor = {owner:screenOwner(), scrollTop:viewport.scrollTop, height, scale, y:targetY};
    return 'body';
  }
  type Capture = ReturnType<Interaction["capture"]>;
  type SequenceAction = Exclude<NonNullable<ReturnType<typeof editorSequenceSuffix>>, {kind: "cancel"}>;
  let pending: (EditorKeySequence & {target: Capture}) | undefined;
  let gesture: {key: string; run: () => void; boundary: AbortController; released: boolean} | undefined;
  const sequenceEvents = new WeakSet<KeyboardEvent>();
  const sequenceBlocked = () => context.composing || context.clipboardBusy || files.busy ||
    document.querySelector("dialog[open]");
  const suffix = (event: KeyboardEvent) => pending && editorSequenceSuffix(pending, event);
  input.addEventListener("rhwp:editor-sequence-pending", event => {
    const key = (event as CustomEvent<KeyboardEvent>).detail;
    if (key && suffix(key) && !sequenceBlocked()) event.preventDefault();
  });

  const openList = (outline = false) => {
    const state = formatMenuState(editor).get("paragraph-lists")!;
    if (state.disabled) throw Error(state.reason);
    document.dispatchEvent(new CustomEvent("rhwp:paragraph-lists", {detail: outline ? "Outline" : undefined}));
  };
  const executeSequence = (target: Capture, event: KeyboardEvent, action: SequenceAction) => {
    const {kind, key, label} = action;
    if (kind === "disabled") return;
    try {
      const current = editor.capture();
      if (!sameEditTarget(target, current))
        throw Error(`문서·리비전·선택이 변경되었습니다. ${label}를 다시 실행하세요.`);

      if (kind === "view") {
        document.dispatchEvent(new CustomEvent("rhwp:view-sequence", {detail: viewSequenceAction(key)}));
      } else if (kind === "query") {
        document.dispatchEvent(new CustomEvent("rhwp:query-shortcut", {detail: key}));
      } else if (kind === "color") {
        const color = hancomColorKeys.find(([letter]) => letter.toLowerCase() === key)![1];
        safe(() => editor.execute({type: "char", props: {textColor: color}}, target));
      } else if (kind === "list" || kind === "dialog" && key === "n") {
        openList(kind === "list" && key === "o");
      } else if (key === "t") {
        // Keep the existing wire ID for the deployed usage collector and its history.
        recordUsageShortcut(document, event, "table:create", label === "Alt+N+T" ? "Alt+N,T" : label);
        document.dispatchEvent(new CustomEvent("rhwp:table-insert"));
      } else if (key === " ") {
        safe(() => editor.execute({type: "insert", text: "\u2007"}, target));
      } else if (["n", "e", "s", "c"].includes(key)) {
        const detail = {n: "footnote", e: "endnote", s: "page-hide", c: "caption"}[key];
        document.dispatchEvent(new CustomEvent("rhwp:remaining-open", {detail}));
      } else if (key === "b") {
        const reason = textboxInsertReason(adapter, current.selection);
        if (reason) throw Error(reason);
        const launch = document.getElementById("textbox-insert-open") as HTMLButtonElement | null;
        if (!launch) throw Error("현재 화면에는 빈 글상자 삽입 입구가 없습니다.");
        if (launch.disabled) throw Error(launch.title || "현재 선택에서는 글상자를 넣을 수 없습니다.");
        launch.click();
      } else if (key === "i") {
        if (!document.getElementById("picture-dialog")) throw Error("현재 화면에는 그림 넣기 입구가 없습니다.");
        document.dispatchEvent(new CustomEvent("rhwp:picture-insert"));
      } else {
        if (!context.headerFooter) throw Error("현재 화면에는 머리말·꼬리말 입구가 없습니다.");
        context.headerFooter.open();
      }
    } catch (error) { files.ui.error(error); }
  };

  const ownsFocus = () => document.activeElement === viewport || document.activeElement === input;
  const cancelGesture = () => {
    gesture?.boundary.abort();
    gesture = undefined;
  };
  const cancelSequence = () => { pending = undefined; cancelGesture(); };
  const runAfterRelease = (key: KeyboardEvent, run: () => void) => {
    const boundary = new AbortController();
    gesture = {key: sequenceKey(key), run, boundary, released: false};
    const consumeInput = (event: Event) => {
      if (event.target !== input && event.target !== viewport) return;
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of ["compositionstart", "compositionupdate", "compositionend", "beforeinput", "input"])
      window.addEventListener(type, consumeInput, {capture:true, signal:boundary.signal});
    // An IME can still deliver the suffix as preedit after keydown.
    viewport.focus({preventScroll:true});
  };
  input.addEventListener("rhwp:shortcut-after-release", event => {
    const {key, run} = (event as CustomEvent<{key: KeyboardEvent; run: () => void}>).detail;
    if (gesture || sequenceBlocked()) return;
    try {
      const captured = editor.capture();
      runAfterRelease(key, () => {
        try {
          if (sameEditTarget(captured, editor.capture())) run();
        } catch (error) { files.ui.error(error); }
      });
    } catch (error) { files.ui.error(error); }
  });
  const finishGesture = (finished: NonNullable<typeof gesture>) => {
    if (gesture !== finished) return;
    const ready = ownsFocus() && document.hasFocus() && !document.hidden && !sequenceBlocked();
    cancelGesture();
    if (ready) finished.run();
    if (!document.querySelector("dialog[open]") && document.activeElement === viewport) focus();
  };
  const consumeSequenceKey = (event: KeyboardEvent) => {
    if (!event.cancelable) return false;
    event.preventDefault();
    sequenceEvents.add(event);
    screenAnchor = undefined;
    resizeKeyHold.cancel();
    editor.resetBlockSequence();
    return true;
  };
  window.addEventListener("keydown", event => {
    // A new physical press can arrive before the release timer runs.
    // Finish the previous command before admitting another combination.
    if (gesture?.released) finishGesture(gesture);
    if (gesture && ownsFocus()) {
      if (sequenceKey(event) === gesture.key) consumeSequenceKey(event);
      else if (event.key === "Escape" && consumeSequenceKey(event)) {
        cancelGesture();
        focus();
      }
      return;
    }
    const prefix = editorSequencePrefix(event);
    if (!pending && !prefix) return;
    if (event.defaultPrevented || event.target !== input || sequenceBlocked() || event.isComposing ||
        event.getModifierState("AltGraph")) {
      pending = undefined;
      return;
    }
    if (modifierKey(event)) return;
    const action = suffix(event);
    if (pending && action) {
      if (!consumeSequenceKey(event) || event.repeat) return;
      const {target} = pending;
      pending = undefined;
      if (action.kind !== "cancel") runAfterRelease(event, () => executeSequence(target, event, action));
      return;
    }
    if (prefix && consumeSequenceKey(event)) {
      if (!event.repeat) {
        pending = undefined;
        try { pending = {prefix, target: editor.capture()}; }
        catch (error) { files.ui.error(error); }
      }
    } else pending = undefined;
  }, true);
  window.addEventListener("keyup", event => {
    const finished = gesture;
    if (!finished || sequenceKey(event) !== finished.key) return;
    // Give the release's native input events the rest of the current task.
    finished.released = true;
    setTimeout(() => finishGesture(finished), 0);
  }, true);
  document.addEventListener("focusin", event => {
    if (event.target !== input) {
      pending = undefined;
      editor.resetBlockSequence();
    }
    if (event.target !== viewport && event.target !== input) cancelGesture();
  });
  input.addEventListener("blur", () => { pending = undefined; });
  window.addEventListener("blur", cancelSequence);
  document.addEventListener("pointerdown", cancelSequence, true);
  document.addEventListener("compositionstart", () => { pending = undefined; }, true);
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancelSequence(); });
  let cellBlockEnter=false;
  const resizeKeyHold = new ResizeKeyHold();
  const resizeKeyContext = () => ({ documentId: adapter.documentId, revision: adapter.revision, selection: editor.selection });
  window.addEventListener('keyup',e=>{if(e.key==='Enter')cellBlockEnter=false;resizeKeyHold.release(e.key);},true);
  window.addEventListener('blur',()=>{cellBlockEnter=false;editor.resetBlockSequence();resizeKeyHold.cancel();});
  document.addEventListener('pointerdown',()=>resizeKeyHold.cancel(),true);
  document.addEventListener('focusin',e=>{if(e.target!==input)resizeKeyHold.cancel();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)resizeKeyHold.cancel();});
  window.addEventListener("keydown", (e) => {
    if (sequenceEvents.has(e)) return;
    const screenKey = isWindowsScreenStep(e, platform);
    if (!screenKey) screenAnchor = undefined;
    if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !e.key.startsWith('Arrow')) resizeKeyHold.cancel();
    if (e.key !== "F3" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || e.keyCode === 229 || e.getModifierState("AltGraph")) editor.resetBlockSequence();
    if (!context.composing && pages.querySelector("[data-ime-canvas]")) render();
    const target = e.target as HTMLElement;
    const keys = shortcutKeyInput(e, target === input && commandSelection(editor.selection.kind));
    const process = isProcessKey(e);
    if (document.querySelector("dialog[open]") || context.composing || context.clipboardBusy ||
        files.busy || e.isComposing || isProcessKey(keys)) {
      resizeKeyHold.cancel();
      return;
    }
    if (target !== input) {
      editor.resetBlockSequence();
      if (target.closest("input,select,textarea,[contenteditable=true]")) return;
      // Buttons and native disclosure titles own their plain keys, while exact global editor
      // shortcuts (save/undo/format) remain available on the toolbar.
      if (target.closest("button,a,summary") && !e.ctrlKey && !e.metaKey && !e.altKey)
        return;
    }
    const configured = context.menuSettings?.route({...keys, repeat: e.repeat});
    const route = configured ?? routeKey(keys, editor.selection);
    if(route.kind==='table-calculation'&&target!==input)return;
    if (route.kind === 'view' && ['cell-start-extend', 'paragraph-start', 'paragraph-end', 'page-start', 'cell-rows', 'cell-extend', 'block', 'word', 'paragraph', 'word-across', 'cell-columns', 'cell-neighbour', 'table-exit', 'object-next', 'column'].includes(route.operation) && target !== input) return;
    if (route.kind === 'view' && route.operation === 'paragraph-start' && !e.cancelable) return;
    if ((route.kind === 'cell-block-format' || route.kind === 'existing-ui') && target !== input) return;
    if(route.kind==='command'&&route.command.type==='insert'&&route.command.text==='\u00ad'&&target!==input)return;
    if(e.key==='Enter'){
      if(e.repeat&&cellBlockEnter){e.preventDefault();return;}
      cellBlockEnter=route.kind==='view'&&route.operation==='escape'&&!route.extend;
    }else cellBlockEnter=false;
    if (route.kind === "input" || route.kind === "browser") return;
    // A new native intent must not run alongside an uncancelable browser default.
    if(!e.cancelable&&(route.kind==='paragraph-list-toggle'||route.kind==='table-calculation'||route.kind==='existing-ui'||route.kind==='view'&&['word-across','cell-columns','cell-neighbour','table-exit','object-next','column'].includes(route.operation)||route.kind==='command'&&(['delete-word','delete-line-end','list-level','line-spacing-step','control-key','table-split','paragraph-move','paper','cell-equal'].includes(route.command.type)||route.command.type==='insert'&&['\u00a0','\u00ad'].includes(route.command.text)||route.command.type==='resize'&&route.command.cellOnly||route.command.type==='char'&&e.altKey&&e.shiftKey&&e.code==='KeyC'||route.command.type==='delete'&&editor.selection.kind==='table')))return;
    // Standalone Save As uses the same guarded lifecycle as the toolbar.
    if (route.kind === "save" && route.as && window.parent !== window) return;
    // Let the browser deliver its copy/paste DataTransfer on the editor.
    if (!configured) recordUsageShortcut(document,e,route);
    // Ctrl+Insert retains its explicit editor route.
    if (!process && route.kind === "clipboard" && target === input &&
        (route.operation === "paste" || route.operation === "copy" && shortcutLetter(e) === "c")) return;
    if (process && !e.cancelable) return;
    e.preventDefault();
    if (process && target === input) {
      if (!e.repeat) afterShortcutRelease(input, e, run);
    } else run();

    function run() {
      if (target === input && route.kind === "command" && route.command.type === "list-level") {
        if (!e.repeat) input.dispatchEvent(new CustomEvent("rhwp:list-level", {detail: route.command}));
        return;
      }
      if (target === input && route.kind === "command" && route.command.type === "delete" &&
          (keys.key === "Delete" || keys.key === "Backspace") &&
          !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!e.cancelable || context.confirmAdjacentObjectDelete(route.command.backward, e.repeat)) return;
      }
      if (target === input && route.kind === "command" && route.command.type === "delete-line-end" &&
          context.confirmLineEndDelete(e.repeat)) return;
      const heldResize=!process&&e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&
        keys.key.startsWith('Arrow')&&route.kind==='command'&&route.command.type==='resize' ? route.command : undefined;
      if(heldResize){
        if(target!==input||!e.cancelable){resizeKeyHold.cancel();return;}
        if(e.repeat){
          const key=keys.key,command=heldResize;
          resizeKeyHold.repeat(key,e.timeStamp,resizeKeyContext(),()=>{
            if(!resizeKeyHold.matches(key,resizeKeyContext())||document.hidden||document.activeElement!==input||
              document.querySelector('dialog[open]')||context.composing||context.clipboardBusy||files.busy){resizeKeyHold.cancel();return;}
            const revision=adapter.revision;
            safe(()=>editor.execute(command),false,true);
            if(adapter.revision!==revision&&$("error").hidden){resizeKeyHold.completed(key,resizeKeyContext());revealCursor();}
            else resizeKeyHold.cancel(); // actual floor/refusal is terminal, never a spin
          });
          return;
        }
        if(!resizeKeyHold.accepts(keys.key,false,e.timeStamp,resizeKeyContext()))return;
      }else resizeKeyHold.cancel();
      const resizeRevision=adapter.revision;
      if(route.kind==='existing-ui'){if(!e.repeat||route.action.startsWith('local-'))document.dispatchEvent(new CustomEvent('rhwp:shortcut-ui',{detail:route.action}));return;}
      // Holding F5 is one press, not several explicit cell-selection stages.
      if (route.kind === "view" && ['f5', 'cell-rows', 'cell-extend', 'block'].includes(route.operation) && e.repeat) return;
      if(route.kind==='script-cycle'&&e.repeat)return;
      if (route.kind === 'table-calculation') return;
      if (route.kind === "paragraph-list-toggle") {
        if (!e.repeat) input.dispatchEvent(new CustomEvent("rhwp:paragraph-list-toggle", {
          detail: { mode: route.mode, captured: editor.capture() },
        }));
        return;
      }
      if (route.kind === "format-copy") {
        if (!e.repeat) input.dispatchEvent(new Event("rhwp:format-copy"));
        return;
      }
      if (route.kind === "clipboard") {
        void clipboardAction(route.operation);
        return;
      }
      // Last-cell Tab mutates through the ordinary guarded Command/History route
      // and needs a full render, unlike caret-only Tab traversal.
      if (route.kind === "view" && route.operation === "tab" && editor.tabAddsRow(route.extend)) {
        safe(() => editor.tab(route.extend));
        return;
      }
      let revealed = false;
      let screenScrolled = false;
      const textDelete = route.kind === "command" && route.command.type === "delete" &&
        (editor.selection.kind === "caret" || editor.selection.kind === "text");
      if (route.kind === "view")
        updateView(() => {
          switch (route.operation) {
            case "all":
              editor.selectAll();
              break;
            case "f5":
              editor.f5(e.isTrusted && !e.repeat && !e.isComposing && e.keyCode !== 229 ? context.f5ReadEpoch : undefined);
              if (editor.selection.kind === "cells") recordDiagnosticCommand("cell-block", "ok");
              else if (editor.selection.kind === "table") recordDiagnosticCommand("table-select", "ok");
              break;
            case 'object-next':
              editor.nextBodyObject(route.extend);
              break;
            case 'cell-columns':
              editor.selectCellRows(true);
              break;
            case 'cell-neighbour':
              editor.moveCellNeighbour(route.key);
              break;
            case 'table-exit':
              editor.leaveTable();
              break;
            case 'cell-rows':
              editor.selectCellRows();
              break;
            case 'cell-start-extend':
              editor.startCellExtension();
              break;
            case 'cell-extend':
              editor.extendCells();
              if (editor.selection.kind === "cells") recordDiagnosticCommand("cell-range", "ok");
              break;
            case "block":
              editor.advanceBlock();
              break;
            case "escape":
              editor.cancelBlock(route.key === "Enter");
              break;
            case "tab":
              editor.tab(route.extend);
              break;
            case "move": {
              const screen = screenKey && target === input ? moveScreen(route.key === "PageDown") : undefined;
              if (screen) {
                screenScrolled = screen === "body";
                break;
              }
              screenAnchor = undefined;
              editor.move(route.key, route.extend, viewport.clientHeight - 50, nativeWindows && target === input);
              break;
            }
            case "column":
              editor.moveColumn(route.key==='ArrowRight'?1:-1);break;
            case "paragraph":
              editor.moveParagraph(route.key === "ArrowDown" ? 1 : -1);
              break;
            case "word-across":
            case "word":
              editor.moveWord(route.key === "ArrowRight" ? 1 : -1,route.operation==='word-across',route.extend);
              break;
            case "document":
              if (files.busy || context.clipboardBusy || files.state().transition)
                throw Error("문서 작업이 끝난 뒤 처음·끝으로 이동하세요.");
              editor.documentBoundary(route.key === "End", route.extend);
              // Long jumps may mount their destination in the next paint.
              {
                const destination = editor.selection;
                requestAnimationFrame(() => {
                  if (ownsCaret(destination) && viewport.isConnected) {
                    revealCursor();
                    let contextHeights = 0;
                    const end = destination.kind === "caret" ? destination.focus : undefined;
                    if (route.key === "End" && end?.kind === "body") {
                      try {
                        const current = editor.cursorRect();
                        contextHeights = endContextHeights(current, end, adapter.runs(current.pageIndex));
                      } catch {
                        // Layout for surrounding text is optional. The native
                        // insertion point remains the navigation target.
                      }
                    }
                    checkCaret(()=>ownsCaret(destination),true,contextHeights);
                  }
                });
              }
              break;
            case "screen-boundary": {
              if (route.extend) break;
              if (files.busy || context.clipboardBusy || files.state().transition)
                throw Error("문서 작업이 끝난 뒤 화면 처음·끝으로 이동하세요.");
              const viewportTop = viewport.getBoundingClientRect().top + viewport.clientTop;
              const viewportBottom = viewportTop + viewport.clientHeight;
              const bounds = Array.from(pages.querySelectorAll<HTMLElement>('.page[data-page]')).flatMap(page => {
                const rect = page.getBoundingClientRect();
                if (rect.bottom <= viewportTop || rect.top >= viewportBottom || rect.width <= 0) return [];
                const scale = pageScale(page, rect);
                return [{page: Number(page.dataset.page), top:(viewportTop-rect.top)/scale,
                  bottom:(viewportBottom-rect.top)/scale}];
              });
              editor.screenBoundary(route.key === "End", bounds);
              break;
            }
            case "paragraph-start":
            case "paragraph-end":
            case "page-start":
              editor.navigateBoundary(route.operation, route.key === "PageDown", nativeWindows);
              break;
          }
        }, route.operation === "f5" ? () => { if (!dialog.open) revealCursor(); } : undefined,
          route.operation === "f5" && e.isTrusted && !e.repeat && !e.isComposing && e.keyCode!==229);
      else
        revealed = safe(() => {
          switch (route.kind) {
            case 'cell-block-format':
              document.dispatchEvent(new CustomEvent('rhwp:cell-block-format',{detail:route.background}));
              break;
            case "script-cycle":
              editor.execute(lowerMenuCommand(editor,{type:"script-cycle"}));
              break;
            case "command":
              editor.execute(lowerMenuCommand(editor, route.command));
              break;
            case "history":
              runHistory(editor, route.redo, context.clipboardBusy || files.busy);
              break;
            case "format":
              format(route.target);
              break;
            case "print":
              document.getElementById("print-button")?.click();break;
            case "search":
              if (!e.repeat) openEditorSearch(editor, route.replace);
              break;
            case "save":
              if (!e.repeat) void save(route.as === true);
              break;
            case "unsupported":
              throw Error(route.message);
          }
        }, route.kind === "history" || route.kind === "command" && ["insert", "delete", "break"].includes(route.command.type),
          route.kind === "command" && route.command.type === "resize") === true;
      if(heldResize){
        if(adapter.revision!==resizeRevision&&$("error").hidden)resizeKeyHold.completed(keys.key,resizeKeyContext());
        else resizeKeyHold.cancel(); // content floor/refusal/error must not spin
      }
      if (!dialog.open) {
        if (!screenScrolled && !(revealed && (textDelete || (route.kind === "command" && route.command.type === "break"))) &&
            !(route.kind === "view" && ["all", "block", "f5"].includes(route.operation))) revealCursor();
        if (route.kind === "view" && ["document", "paragraph-start", "paragraph-end", "page-start", "word", "paragraph"].includes(route.operation))
          document.dispatchEvent(new CustomEvent("rhwp:reveal-selection"));
        focus();
        if (!screenScrolled && route.kind==='view' && route.operation!=='document' &&
            editor.selection.kind==='caret') {
          const destination=editor.selection;
          checkCaret(()=>ownsCaret(destination),false);
        }
      }
    }
  });
}

import { requestEditorSubmit } from "./local-form-action.js";
import { paragraphAutoTabs } from "./formatting.js";
import { objectLinePalette } from './object-line-palette.js';
import { formatDisclosure } from './format-dialog-layout.js';
// UI1-PARA-INITIAL/EXTENDED/TABS/BORDER. Presentation of existing drafts only.
const lifetimes=new WeakMap<HTMLElement,AbortController>();
export function resetHancomParagraphDialog(root:HTMLElement){lifetimes.get(root)?.abort();lifetimes.delete(root);root.closest("dialog")?.querySelector(".paragraph-close")?.remove();}
const paragraphMetricFields = new Map([
  ["f", "marginLeft"], ["o", "marginRight"], ["k", "lineSpacing"],
  ["u", "spacingBefore"], ["v", "spacingAfter"], ["j", "firstLineAmount"],
]);
export function focusParagraphMetricShortcut(
  e: KeyboardEvent, dialog: HTMLDialogElement, reveal?: () => void,
): boolean {
  if (!dialog.open || e.defaultPrevented || !e.cancelable || e.repeat || e.isComposing || e.keyCode === 229 ||
      !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.getModifierState("AltGraph")) return false;
  const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.key;
  const name = paragraphMetricFields.get(key.toLowerCase());
  if (!name) return false;
  const field = dialog.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!field || field.disabled || field.readOnly) return false;
  reveal?.();
  if (!field.getClientRects().length) return false;
  e.preventDefault(); e.stopPropagation();
  field.focus({preventScroll: true});
  field.select();
  return true;
}
export function mountHancomParagraphDialog(root: HTMLElement, nestedParagraph = false) {
  const lifetime=new AbortController();lifetimes.set(root,lifetime);
  const dialog=root.closest<HTMLDialogElement>("dialog")!, nav=root.querySelector<HTMLElement>(":scope > nav")!;
  if (!nav) return;
  const rows=new Map([...root.querySelectorAll<HTMLElement>("label[data-field]")].map(r=>[r.dataset.field!,r]));
  const fields=new Map([...rows].map(([name,r])=>[name,r.querySelector<HTMLInputElement|HTMLSelectElement>(`[name="${name}"]`)!]));
  const tabs=[...nav.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  const panels=[0,1,2,3].map(i=>{
    const tab=tabs[i===3?1:0];
    const p=document.createElement("section");p.className="paragraph-tab-panel";p.id=`paragraph-panel-${i}`;
    if(i===0||i===3){p.setAttribute("role","tabpanel");tab.id=`paragraph-tab-${i}`;tab.setAttribute("aria-controls",p.id);p.setAttribute("aria-labelledby",tab.id);}return p;
  });
  const pageByField=new Map<string,number>();
  function group(page:number,title:string){const f=document.createElement("fieldset"),l=document.createElement("legend");l.textContent=title;f.dataset.paragraphGroup=title;f.append(l);panels[page].append(f);return f;}
  function move(names:string[],target:HTMLElement,page:number){for(const name of names){const row=rows.get(name);if(row){target.append(row);pageByField.set(name,page);}}}
  function caption(name:string,text:string){const span=rows.get(name)?.querySelector("span");if(span?.firstChild){fields.get(name)!.setAttribute("aria-label",span.firstChild.textContent??text);span.firstChild.textContent=text;}}
  const alignment=group(0,"정렬 방식");move(["alignment"],alignment,0);
  const alignControl=fields.get("alignment") as HTMLSelectElement;rows.get("alignment")!.dataset.paragraphBacking="true";
  const alignButtons:HTMLButtonElement[]=[];
  for(const [value,text,shortcut] of [["justify","양쪽 정렬","M"],["left","왼쪽 정렬","L"],["center","가운데 정렬","C"],["right","오른쪽 정렬","R"],["distribute","배분 정렬","T"],["split","나눔 정렬","P"]]){
    const b=document.createElement("button");b.type="button";b.dataset.paragraphAlign=value;b.setAttribute("aria-label",text);b.setAttribute("aria-keyshortcuts","Alt+"+shortcut);b.title=text+" (Alt+"+shortcut+")";
    const icon=document.createElement("span");icon.className=`paragraph-align-icon align-${value}`;icon.setAttribute("aria-hidden","true");for(let n=0;n<6;n++)icon.append(document.createElement("i"));b.append(icon);
    b.onclick=()=>{alignControl.value=value;alignControl.dispatchEvent(new Event("change",{bubbles:true}));};alignment.append(b);alignButtons.push(b);
  }
  const margin=group(0,"여백");move(["marginLeft","marginRight"],margin,0);caption("marginLeft","왼쪽 (pt)");caption("marginRight","오른쪽 (pt)");
  const first=group(0,"첫 줄");move(["indent"],first,0);const indentRow=rows.get("indent")!;
  const mode=indentRow.querySelector<HTMLSelectElement>("[name=firstLineKind]")!,amount=indentRow.querySelector<HTMLInputElement>("[name=firstLineAmount]")!;
  indentRow.dataset.paragraphBacking="true";
  // Commit proxy input to the existing draft before panel-level input sync.
  // Waiting for change lets sync restore the old draft during input bubbling.
  const firstRadios:HTMLInputElement[]=[];
  for(const [value,text,shortcut] of [["normal","보통","Alt+N"],["indent","들여쓰기","Alt+A"],["hanging","내어쓰기","Alt+B"]]){
    const label=document.createElement("label"),input=document.createElement("input");input.type="radio";input.name="paragraphFirstLine";input.value=value;
    input.setAttribute("aria-keyshortcuts", shortcut);
    input.oninput=()=>{mode.value=value;mode.dispatchEvent(new Event("change",{bubbles:true}));};label.append(input,document.createTextNode(text));first.append(label);firstRadios.push(input);
  }
  const amountLabel=document.createElement("label");amountLabel.className="paragraph-first-amount";amountLabel.append(document.createTextNode("길이 (pt)"),amount);first.append(amountLabel);
  const spacing=group(0,"간격");move(["lineSpacingType","spacingBefore","lineSpacing","spacingAfter"],spacing,0);
  caption("lineSpacingType","줄 간격");caption("lineSpacing","값");caption("spacingBefore","문단 위 (pt)");caption("spacingAfter","문단 아래 (pt)");
  if (fields.has("koreanBreakUnit")) {
    const breaking=group(0,"줄 나눔 기준");move(["koreanBreakUnit"],breaking,0);caption("koreanBreakUnit","한글 단위");
  }


  const lists=root.querySelector<HTMLElement>("[data-paragraph-lists]");const listMode=lists?.querySelector<HTMLSelectElement>("[name=listMode]");
  const listRadios:HTMLInputElement[]=[];
  let listDisclosure: HTMLDetailsElement | undefined;
  if(lists&&listMode){
    const listGroup=group(1,"문단 종류");
    const originalLabel=listMode.closest<HTMLElement>("label")!;originalLabel.dataset.paragraphBacking="true";
    for(const [value,text]of [["None","없음"],["Outline","개요 문단"],["Number","번호 문단"],["Bullet","글머리표 문단"]]){
      const label=document.createElement("label"),radio=document.createElement("input");radio.type="radio";radio.name="paragraphListMode";radio.value=value;radio.disabled=listMode.disabled;
      radio.oninput=()=>{listMode.value=value;listMode.dispatchEvent(new Event("change",{bubbles:true}));};label.append(radio,document.createTextNode(text));listGroup.append(label);listRadios.push(radio);
    }
    listGroup.append(lists);
    listDisclosure = formatDisclosure("문단 번호·글머리표", listGroup);
    listDisclosure.dataset.paragraphOptions = "list";
  }
  const toggles:{proxy:HTMLInputElement;source:HTMLSelectElement}[]=[];
  function toggle(name: string, target: HTMLElement) {
    const source=fields.get(name) as HTMLSelectElement,row=rows.get(name)!,text=row.querySelector("span")!.firstChild?.textContent??name;
    row.dataset.paragraphBacking="true";const label=document.createElement("label"),proxy=document.createElement("input");proxy.type="checkbox";proxy.setAttribute("aria-label",text);proxy.title=source.title;
    proxy.oninput=()=>{source.value=String(proxy.checked);source.dispatchEvent(new Event("change",{bubbles:true}));};label.append(proxy,document.createTextNode(text));target.append(label);toggles.push({proxy,source});
  }
  if (!nestedParagraph) {
    const other=group(1,"기타");
    const boolNames=["widowOrphan","keepWithNext","keepLines","pageBreakBefore","fontLineHeight","singleLine","autoSpaceKrEn","autoSpaceKrNum"];
    move([...boolNames,"verticalAlign"],other,1);
    for (const name of boolNames) toggle(name, other);
    // Keep the vertical alignment control after the checkboxes.
    other.append(rows.get('verticalAlign')!);
  }
  const extra=root.querySelector<HTMLElement>("[data-paragraph-adjustments]");
  const extraDetails = extra && formatDisclosure("여백·들여쓰기 증감", extra);
  if (extra) extra.hidden = false;
  const tabEditor=root.querySelector<HTMLElement>("[data-tab-stops-draft]");
  if(tabEditor){tabEditor.hidden=false;panels[2].append(tabEditor);}
  const autoTabs = group(2, "자동 탭");
  for (const [name] of paragraphAutoTabs) {
    move([name], autoTabs, 2);
    toggle(name, autoTabs);
  }
  const palettes=new Map<string,ReturnType<typeof objectLinePalette>>();
  function colorProxy(name:string,target:HTMLElement,label:string,accessible:string){
    move([name],target,3);caption(name,label);
    const source=fields.get(name)!,row=rows.get(name)!;row.dataset.paragraphBacking='true';
    const palette=objectLinePalette(source.value,lifetime.signal,{
      id:'paragraph-color-'+name.replace('.','-')+'-popup',label:accessible,caption:label,
      keep:true,allowNone:name==='paragraphBackground',boundary:root,onChange:value=>{
        if(source instanceof HTMLSelectElement&&![...source.options].some(o=>o.value===value))source.add(new Option(value,value));
        source.value=value;source.dispatchEvent(new Event('change',{bubbles:true}));
      }
    });
    palette.row.classList.add('paragraph-color-palette');palette.row.dataset.paragraphColorRow=name;
    const trigger=palette.row.querySelector<HTMLButtonElement>('[data-object-line-color]')!;
    delete trigger.dataset.objectLineColor;trigger.dataset.paragraphColor=name;trigger.disabled=source.disabled;
    trigger.title=source.disabled?source.title:accessible;
    target.append(palette.row);palettes.set(name,palette);
  }
  const borders=group(3,"테두리"),edges=document.createElement("div");edges.className="paragraph-edge-picker";let edge="Left";const edgeButtons:HTMLButtonElement[]=[];
  const all = document.createElement("button");
  all.type = "button"; all.dataset.paragraphEdge = "All"; all.textContent = "네 면";
  let useAll = true;
  all.onclick = () => { useAll = true; sync(); };
  edges.append(all);
  const directions = ["Left","Right","Top","Bottom"];
  for(const [side,text]of [["Left","왼쪽"],["Right","오른쪽"],["Top","위"],["Bottom","아래"]]){
    const b=document.createElement("button");b.type="button";b.textContent=text;b.dataset.paragraphEdge=side;b.onclick=()=>{edge=side;useAll=false;sync();};edges.append(b);edgeButtons.push(b);
    move(["type","width"].map(k=>`border${side}.${k}`),borders,3);for(const [k,label]of [["type","종류"],["width","굵기"]])caption(`border${side}.${k}`,label);
    colorProxy(`border${side}.color`,borders,'색',`${text} 문단 테두리 색`);
  }
  move(["borderConnect"],borders,3);borders.append(edges);
  const connectSource=fields.get("borderConnect") as HTMLSelectElement,connectRow=rows.get("borderConnect")!;connectRow.dataset.paragraphBacking="true";const connectLabel=document.createElement("label"),connectProxy=document.createElement("input");connectProxy.type="checkbox";connectProxy.name="paragraphBorderConnect";connectProxy.oninput=()=>{connectSource.value=String(connectProxy.checked);connectSource.dispatchEvent(new Event("change",{bubbles:true}));};connectLabel.append(connectProxy,document.createTextNode("문단 테두리 연결"));borders.append(connectLabel);toggles.push({proxy:connectProxy,source:connectSource});
  const background=group(3,"배경");colorProxy("paragraphBackground",background,"면 색","문단 배경 면 색");
  const gaps=group(3,"간격");move(["borderGap0","borderGap2","borderGap1","borderGap3","borderIgnoreMargin"],gaps,3);
  toggle("borderIgnoreMargin",gaps);
  for(let i=0;i<4;i++)caption(`borderGap${i}`,["왼쪽 (pt)","오른쪽 (pt)","위쪽 (pt)","아래쪽 (pt)"][i]);
  const flow = panels[1].hasChildNodes() ? formatDisclosure("문단 보호·자동 간격", panels[1]) : undefined;
  const tabSettings = formatDisclosure("탭 설정", panels[2]);
  for (const section of [listDisclosure, tabSettings, extraDetails, flow]) {
    if (section) panels[0].append(section);
  }
  root.replaceChildren(nav,panels[0],panels[3]);
  dialog.querySelector(".paragraph-close")?.remove();const close=document.createElement("button");close.type="button";close.className="paragraph-close";close.setAttribute("aria-label","문단 모양 닫기");close.textContent="×";close.onclick=()=>dialog.querySelector<HTMLButtonElement>("#cancel")!.click();root.before(close);
  function revealRequestedGroup() {
    const group = nav.querySelector<HTMLElement>('[data-format-group][aria-pressed="true"]')?.dataset.formatGroup;
    const requested = group === "문단 번호·글머리표" ? listDisclosure : group === "탭" ? tabSettings
      : group === "여백·들여쓰기 증감" ? extraDetails : group === "문단 보호" || group === "자동 간격" ? flow : undefined;
    if (requested) requested.open = true;
  }
  function sync(){
    const active=tabs[1]?.getAttribute("aria-selected")==="true"?3:0;panels.forEach((p,i)=>p.hidden=i===3?active!==3:i===0?active!==0:false);
    for(const [name,row]of rows){const side=/^border(Left|Right|Top|Bottom)\./.exec(name)?.[1];row.hidden=(active===3?pageByField.get(name)!==3:pageByField.get(name)===3)||!!side&&side!==edge;}
    for(const [name,palette]of palettes){palette.row.hidden=rows.get(name)!.hidden;palette.setValue(fields.get(name)!.value);if(palette.row.hidden)palette.close(false);}
    if(tabEditor)tabEditor.hidden=false;if(extra)extra.hidden=false;if(lists)lists.hidden=false;
    for(const b of alignButtons){b.dataset.valueState=alignControl.dataset.valueState;
      if(alignControl.value===""&&alignControl.dataset.valueState==="unavailable")b.removeAttribute("aria-pressed");else b.setAttribute("aria-pressed",alignControl.value===""?"mixed":String(alignControl.value===b.dataset.paragraphAlign));}
    for(const r of firstRadios)r.checked=r.value===mode.value;
    for(const r of listRadios)r.checked=r.value===listMode?.value;
    for(const {proxy,source}of toggles){proxy.checked=source.value==="true";proxy.indeterminate=source.value==="";proxy.disabled=source.disabled||(!proxy.checked&&!!source.querySelector<HTMLOptionElement>('option[value="true"]')?.disabled);proxy.title=source.title;}
    for (const {proxy} of toggles) {
      if (panels[1].contains(proxy)) proxy.closest("label")!.hidden = proxy.disabled;
    }
    const vertical = rows.get("verticalAlign");
    if (vertical && fields.get("verticalAlign")?.disabled) vertical.hidden = true;
    if (flow) flow.hidden = !panels[1].querySelector("input:not(:disabled),select[name=verticalAlign]:not(:disabled)");
    all.setAttribute("aria-pressed",String(useAll));
    for(const b of edgeButtons)b.setAttribute("aria-pressed",String(!useAll&&b.dataset.paragraphEdge===edge));
  }
  nav.addEventListener("click", () => { revealRequestedGroup(); sync(); });
  revealRequestedGroup();
  const events = {signal:lifetime.signal};
  // Mirror only the field the user explicitly changed. Opening or changing
  // sides must not normalize different borders in an imported document.
  root.addEventListener("change",event=>{
    const field = event.target as HTMLInputElement;
    const key = /^border(Left|Right|Top|Bottom)\.(type|width|color)$/.exec(field.name);
    if (useAll && key && key[1] === edge) {
      for (const side of directions) {
        if (side === edge) continue;
        const control = fields.get(`border${side}.${key[2]}`);
        if (!control || control.disabled) continue;
        if (control instanceof HTMLSelectElement && ![...control.options].some(option=>option.value===field.value))
          control.add(new Option(field.value,field.value));
        control.value=field.value;
        control.dispatchEvent(new Event("change"));
      }
    }
    sync();
  },events);
  root.addEventListener("input",sync,events);
  root.addEventListener("invalid",event=>{
    const field=event.target as HTMLInputElement;
    const side=/^border(Left|Right|Top|Bottom)\./.exec(field.name)?.[1];
    if(side) { edge=side; useAll=false; }
    if(field.name==="firstLineAmount")tabs[0].click();
    const details=field.closest("details");
    if(details)details.open=true;
    sync();
  },{...events,capture:true});
  const localKey=(e:KeyboardEvent)=>{
    if(!dialog.open||e.defaultPrevented||e.isComposing||e.keyCode===229||e.getModifierState("AltGraph")||
        e.ctrlKey||e.metaKey||e.shiftKey||e.repeat||!e.cancelable)return;
    const key=e.key.toLowerCase();
    if(key==="enter"&&e.isTrusted&&!e.altKey&&alignButtons.includes(e.target as HTMLButtonElement)){
      const form=dialog.querySelector("form"), submit=form?.querySelector<HTMLButtonElement>('button[type="submit"]');
      if(form&&submit&&!submit.disabled){e.preventDefault();e.stopPropagation();requestEditorSubmit(form, submit);}
      return;
    }
    if(e.altKey&&key==="d"){e.preventDefault();dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();return;}
    if(focusParagraphMetricShortcut(e,dialog,()=>tabs[0].click()))return;
    if (e.altKey) {
      const code = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : key.toUpperCase();
      const radio = firstRadios.find(r => r.getAttribute("aria-keyshortcuts") === "Alt+" + code);
      if (radio && !radio.disabled) {
        tabs[0].click();
        if (radio.getClientRects().length) {
          e.preventDefault(); e.stopPropagation();
          radio.click(); radio.focus({preventScroll:true}); return;
        }
      }
    }
    // Plain letters only in the dialog chrome, never in a local text field.
    if(!e.altKey&&(e.target as Element)?.closest("input,textarea,select,[contenteditable]"))return;
    if (!e.altKey && !["c","l","r"].includes(key)) return;
    const letter = e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : key.toUpperCase();
    const button = alignButtons.find(b => b.getAttribute("aria-keyshortcuts") === "Alt+" + letter && !b.disabled);
    if (!button || alignControl.disabled ||
        !Array.from(alignControl.options).some(o => o.value === button.dataset.paragraphAlign && !o.disabled)) return;
    e.preventDefault();e.stopPropagation();tabs[0].click();button.click();button.focus({preventScroll:true});
  };
  dialog.addEventListener("keydown",localKey,{signal:lifetime.signal});sync();
}

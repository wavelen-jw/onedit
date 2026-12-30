/** Presentation-only tabs. Moving existing fields never changes their values/disabled state. */
export function managerTabs(root: HTMLElement, groups: readonly (readonly [string,string])[], group: (child: HTMLElement) => string) {
  const children=[...root.children] as HTMLElement[], nav=document.createElement("nav");nav.className="manager-tabs";nav.setAttribute("role","tablist");
  const panels=new Map<string,HTMLElement>(),buttons=new Map<string,HTMLButtonElement>();
  const activate=(id:string)=>{root.dataset.managerTab=id;for(const[key,panel]of panels)panel.hidden=key!==id;for(const[key,b]of buttons){b.setAttribute("aria-selected",String(key===id));b.tabIndex=key===id?0:-1;}};
  groups.forEach(([id,label])=>{const b=document.createElement("button"),panel=document.createElement("section");b.type="button";b.textContent=label;b.dataset.managerTab=id;b.id=root.id+"-tab-"+id;b.setAttribute("role","tab");panel.id=root.id+"-panel-"+id;panel.setAttribute("role","tabpanel");panel.setAttribute("aria-labelledby",b.id);b.setAttribute("aria-controls",panel.id);panels.set(id,panel);buttons.set(id,b);nav.append(b);b.onclick=()=>activate(id);b.addEventListener("keydown",e=>{if(e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();e.stopPropagation();
    const available = [...buttons].filter(([,tab])=>!tab.disabled && !tab.hidden);
    const index = available.findIndex(([key])=>key===id);
    if (index<0) return;
    const n = e.key==="Home" ? 0 : e.key==="End" ? available.length-1 :
      (index+(e.key==="ArrowRight"?1:-1)+available.length)%available.length;
    activate(available[n][0]); available[n][1].focus();});});
  for(const child of children)(panels.get(group(child))??panels.get(groups[0][0])!).append(child);
  root.append(nav,...panels.values());activate(panels.has(root.dataset.managerTab??"")?root.dataset.managerTab!:groups[0][0]);
  return {activate, show(id:string, show:boolean) {
    const tab=buttons.get(id);
    if(!tab)return;
    tab.hidden=!show;
    if (!show && root.dataset.managerTab===id) activate(groups[0][0]);
  }};
}
export function visibleManagerControls(form: HTMLElement) {
  return [...form.querySelectorAll<HTMLElement>('button,input,select')].filter(n=>n.tabIndex>=0&&!(n as HTMLInputElement).disabled&&!n.closest('[hidden]'));
}

export function wrapManagerTab(form: HTMLElement, event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.isComposing || event.keyCode === 229) return;
  const controls = visibleManagerControls(form);
  if (!controls.length) return;
  const index = controls.indexOf(form.ownerDocument.activeElement as HTMLElement);
  const last = controls.length - 1;
  if (index >= 0 && index !== (event.shiftKey ? 0 : last)) return;
  event.preventDefault();
  controls[event.shiftKey ? last : 0].focus();
}

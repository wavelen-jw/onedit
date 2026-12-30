// All dropdown coordinates are in the embedding viewport. An iframe can
// resize independently of the host's screen or its authored breakpoints.
export function placeMenu(anchor: HTMLElement, panel: HTMLElement, child = false) {
  const win = anchor.ownerDocument.defaultView!;
  const v = win.visualViewport;
  const left = (v?.offsetLeft ?? 0) + 6, top = (v?.offsetTop ?? 0) + 6;
  const right = left + (v?.width ?? win.innerWidth) - 12;
  const bottom = top + (v?.height ?? win.innerHeight) - 12;
  const a = anchor.getBoundingClientRect();
  if (!a.width || !a.height) return;
  const set = (name:string, value:string) => panel.style.setProperty(name,value,"important");
  set("position","fixed");
  set("max-width",Math.max(0,right-left)+"px");
  set("min-width","0");
  set("max-height",Math.max(0,bottom-(child ? top : a.bottom))+"px");
  set("right","auto");
  set("bottom","auto");
  const box = panel.getBoundingClientRect();
  let x = a.left, y = a.bottom;
  if (child && (a.right+box.width<=right || a.left-box.width>=left)) {
    x = a.right+box.width<=right ? a.right : a.left-box.width;
    y = Math.max(top, Math.min(bottom-box.height, a.top));
  } else if (child) {
    // In a split pane, clamping a side panel can cover the very summary
    // that opened it. Leave that row reachable for both hover and clicks.
    const below = Math.max(0, bottom-a.bottom);
    const above = Math.max(0, a.top-top);
    const up = below < box.height && above > below;
    const room = up ? above : below;
    set("max-height", room+"px");
    if (up) y = a.top-Math.min(room,box.height);
  }
  set("left",Math.max(left,Math.min(right-box.width,x))+"px");
  set("top",Math.max(top,y)+"px");
}
export function bindMenuPlacement(menu:HTMLElement) {
  const win=menu.ownerDocument.defaultView!;
  const position = () => {
    for (const entry of menu.querySelectorAll<HTMLDetailsElement>(":scope > details[open],details.studio-submenu[open]")) {
      const anchor=entry.querySelector<HTMLElement>(":scope>summary");
      const panel=entry.querySelector<HTMLElement>(":scope>div");
      if(anchor && panel)placeMenu(anchor,panel,entry.parentElement!==menu);
    }
  };
  menu.addEventListener("toggle",position,true);
  // A scrollable parent menu can move the anchor without resizing the frame.
  menu.addEventListener("scroll", e=>{
    if (e.target instanceof HTMLElement && e.target.querySelector("details.studio-submenu[open]")) position();
  },true);
  menu.addEventListener("rhwp:chrome-layout",position);
  win.addEventListener("resize",position);
  win.visualViewport?.addEventListener("resize",position);
  win.visualViewport?.addEventListener("scroll",position);
}

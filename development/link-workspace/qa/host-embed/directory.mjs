import assert from 'node:assert/strict';

// Measure the inner viewport, including the native popover outside #co-bar.
export async function directory(c,width,observe=()=>{}){
  const {p,f}=c,frame=p.locator('iframe');
  const old=await frame.getAttribute('style'),viewport=p.viewportSize();
  await p.bringToFront();
  try{
    await p.setViewportSize({width,height:880});
    await frame.evaluate(e=>e.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:100;background:white');
    await f.waitForFunction(w=>innerWidth===w,width);
    const button=f.locator('#co-people'),panel=f.locator('#co-directory');
    await button.waitFor({state:'visible'});
    const head=(await c.live()).head;
    async function state(label,open){
      const s=await panel.evaluate(async el=>{
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const number=el.querySelector('#co-sync-number');
        const visible=e=>!!e.getClientRects().length && getComputedStyle(e).visibility==='visible';
        const r=el.getBoundingClientRect();
        return {width:innerWidth,open:el.matches(':popover-open'),display:getComputedStyle(el).display,
          visible:visible(el),number:visible(number),text:number.textContent,
          hit:!!r.width&&el.contains(document.elementFromPoint(r.x+15,r.y+15)),
          bar:document.querySelector('#co-bar').innerText};
      });
      await observe(label,s);
      assert.equal(s.width,width);
      assert.equal(s.open,open);
      assert.equal(s.visible,open);
      assert.equal(s.number,open);
      assert.equal(s.hit,open);
      if(open)assert.equal(s.text,'공동 작업본 동기화 번호 '+head);
      else assert.equal(s.display,'none');
      assert.doesNotMatch(s.bar,/버전\s*\d+|동기화 번호/);
    }
    await state('initial',false);
    await button.click();
    await state('open',true);
    await p.keyboard.press('Escape');
    await state('closed',false);
  }finally{
    await frame.evaluate((e,style)=>style===null?e.removeAttribute('style'):e.setAttribute('style',style),old);
    await p.setViewportSize(viewport);
  }
}

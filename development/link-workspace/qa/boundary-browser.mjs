// Run in an assembled room. Only user gestures modify either editor.
import { lab, delay } from './ui-lab.mjs';
import { seed, open, sha, keys } from './fixture.mjs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

await lab(process.argv[2], 2, async ({ clients: [a, b], sync, room, step }) => {
  let seq = 0;
  async function verify(label, key, want, at) {
    const hashes = [],
      p = keys[key];
    for (const c of [a, b]) {
      await c.page.bringToFront();
      const file = await c.download(label);
      execFileSync('unzip', ['-tq', file]);
      const bytes = readFileSync(file),
        doc = open(bytes);
      try {
        const body = p.kind === 'body',
          cell = [p.sec, p.para, p.control, p.cell, 0];
        const text = body
          ? doc.getTextRange(p.sec, p.para, 0, doc.getParagraphLength(p.sec, p.para))
          : doc.getTextInCell(...cell, 0, doc.getCellParagraphLength(...cell));
        assert.equal(text, want);
        const props = JSON.parse(
          body ? doc.getCharPropertiesAt(p.sec, p.para, at) : doc.getCellCharPropertiesAt(...cell, at),
        );
        assert.equal(props.bold, !body);
      } finally {
        doc.free();
      }
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0], hashes[1]);
    step('reopened ' + label, { hashes });
  }
  for (const [key, start] of [
    ['b0_6', 2],
    ['c0_5_0_7', 1],
  ]) {
    const source = seed[key];
    for (const toggle of [true, false])
      for (const reverse of [false, true])
        for (const end of [false, true]) {
          const name = [
            key,
            toggle ? 'toggle-bold' : 'inherited',
            reverse ? 'reverse' : 'forward',
            end ? 'end' : 'start',
          ].join('-');
          const pos = start + Number(end),
            selStart = start + Number(!end);
          const inserted = source.slice(0, pos) + '새' + source.slice(pos);
          const deleted = source.slice(0, start) + '새' + source.slice(start + 1);
          await a.page.bringToFront();
          await a.range(key, start + Number(reverse), start + Number(!reverse));
          await b.page.bringToFront();
          await b.click(key, pos);
          if (toggle) await b.press('Control+b');
          await b.insert('새');
          const [first] = await sync(name, { [key]: inserted }, ++seq);
          // The fixture body starts bold, whereas the data cell starts regular.
          // Check the actual change in both directions, including explicit false.
          const format = room.log.at(-1).action.format;
          assert.equal(!!format, toggle);
          if (toggle) assert.equal(format.bold, key.startsWith('c'));
          const s = first.selection;
          assert.equal(s.kind, 'text');
          assert.deepEqual(
            [s.anchor.offset, s.focus.offset],
            [selStart + Number(reverse), selStart + Number(!reverse)],
          );
          await a.page.bringToFront();
          await a.press(reverse ? 'Backspace' : 'Delete');
          await sync(name + ' delete', { [key]: deleted }, ++seq);
          if (toggle && !reverse && !end) {
            await verify(name, key, deleted, start);
            await a.page.bringToFront();
            await a.press('Control+z');
            await sync(name + ' undo', { [key]: inserted }, ++seq);
            await a.press('Control+y');
            await sync(name + ' redo', { [key]: deleted }, ++seq);
          }
          await a.press('Control+z');
          await sync(name + ' restore selection', { [key]: inserted }, ++seq);
          await b.page.bringToFront();
          await b.press('Control+z');
          await sync(name + ' peer undo', seed, ++seq);
          step('PASS boundary ' + name);
        }
  }
  const key = 'b0_6';
  for (const replace of [false, true]) {
    await a.page.bringToFront();
    await a.range(key, 2, 5);
    await b.page.bringToFront();
    if (replace) await b.range(key, 2, 5);
    else await b.click(key, 3);
    await b.insert('새');
    const expected = replace
      ? seed[key].slice(0, 2) + '새' + seed[key].slice(5)
      : seed[key].slice(0, 3) + '새' + seed[key].slice(3);
    const [state] = await sync('overlapping edit', { [key]: expected }, ++seq);
    assert.equal(state.selection.kind, 'caret');
    await a.page.bringToFront();
    await a.press('Delete');
    await delay(120);
    await a.press('Backspace');
    await delay(120);
    assert.equal(room.head, seq);
    assert.equal((await a.state()).texts[key], expected);
    await a.range(key, 0, 1);
    await a.press('Delete');
    await sync('deliberate reselection', { [key]: expected.slice(1) }, ++seq);
    await a.press('Control+z');
    await sync('undo reselection', { [key]: expected }, ++seq);
    await b.page.bringToFront();
    await b.press('Control+z');
    await sync('restore original', seed, ++seq);
    step('PASS overlapping ' + (replace ? 'replace' : 'insert'));
  }
  // A structural transaction must not disable range protection on future writes.
  {
    const key = 'b0_0',
      lines = seed[key].split('\n');
    const start = lines[0].length + 1;
    const dest = start + lines[2].length + 1;
    [lines[1], lines[2]] = [lines[2], lines[1]];
    const moved = lines.join('\n');
    await a.page.bringToFront();
    await a.range(key, start + 1, start + 4);
    await b.page.bringToFront();
    await b.click(key, start + 1);
    await b.press('Alt+Shift+ArrowDown');
    const [first] = await sync('block follows paragraph move', { [key]: moved }, ++seq);
    assert.equal(first.selection.kind, 'text');
    assert.equal(first.selection.anchor.para, 2);
    await b.click(key, dest + 2);
    await b.press('Control+b');
    await b.insert('새');
    const inserted = moved.slice(0, dest + 2) + '새' + moved.slice(dest + 2);
    const [state] = await sync('insert into moved block', { [key]: inserted }, ++seq);
    assert.equal(state.selection.kind, 'caret');
    await a.page.bringToFront();
    await a.press('Delete');
    await delay(300);
    assert.equal((await a.state()).texts[key], inserted);
    assert.equal(room.head, seq);
    step('PASS moved block protected');
  }
  assert.deepEqual(room.refused, []);
});

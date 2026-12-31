"""Produce synthetic fixtures from the bundled 공동작성.hwpx only."""
import os, copy, re, zipfile
from pathlib import Path
import xml.etree.ElementTree as et
from defusedxml.ElementTree import fromstring
base = Path(os.environ.get('ONEDIT_TABLE_FIXTURES', '.'))
with zipfile.ZipFile(os.environ['ONEDIT_FILE']) as z:
    section = z.read('Contents/section0.xml')
    original = fromstring(section, forbid_dtd=True)
    for k, v in re.findall('xmlns:(\\w+)="([^"]+)"', section.decode()):
        et.register_namespace(k, v)
    for name in ['nested', 'protect', 'deep']:
        root = copy.deepcopy(original)
        tbl = root.find('.//{*}tbl')
        template = copy.deepcopy(tbl)

        def child(parent, idx):
            t = copy.deepcopy(template)
            t.set('id', str(idx))
            t.set('rowCnt', '2')
            t.set('colCnt', '2')
            t.find('{*}sz').set('width', str(12000 if idx == 2 else 4200))
            t.find('{*}sz').set('height', '4200')
            t.find('{*}pos').set('treatAsChar', '1')
            for z in t.findall('{*}outMargin') + t.findall('{*}inMargin'):
                for k in z.attrib:
                    z.set(k, '0')
            for z in t.findall('.//{*}cellMargin'):
                for k in z.attrib:
                    z.set(k, '0')
            for r, tr in enumerate(t.findall('{*}tr')):
                if r > 1:
                    t.remove(tr)
                    continue
                for c, cell in enumerate(tr.findall('{*}tc')):
                    if c > 1:
                        tr.remove(cell)
                        continue
                    cell.find('{*}cellSz').set('width', str(6000 if idx == 2 else 2100))
                    cell.find('{*}cellSz').set('height', '2100')
                    for k in cell.findall('.//{*}t'):
                        k.text = '가'
            target = parent.findall('{*}tr')[0].findall('{*}tc')[0].find('.//{*}run')
            for k in list(target):
                target.remove(k)
            target.append(t)
            return t
        if name == 'protect':
            tbl.findall('.//{*}tc')[0].set('protect', '1')
        else:
            kid = child(tbl, 2)
            if name == 'deep':
                child(kid, 3)
        with zipfile.ZipFile(base / (name + '.hwpx'), 'x') as out:
            for entry in z.infolist():
                out.writestr(copy.copy(entry), et.tostring(root, encoding='utf-8', xml_declaration=True) if entry.filename == 'Contents/section0.xml' else z.read(entry))

# A standalone inline table and a floating child of an otherwise identical
# 2-level table let the replay tests isolate movement from unrelated edits.
for source, name in [(Path(os.environ['ONEDIT_FILE']), 'inline'), (base / 'nested.hwpx', 'float')]:
    with zipfile.ZipFile(source) as data, zipfile.ZipFile(base / (name + '.hwpx'), 'x') as out:
        for entry in data.infolist():
            raw = data.read(entry)
            if entry.filename == 'Contents/section0.xml':
                if name == 'float':
                    raw = raw.replace(b'treatAsChar="1"', b'treatAsChar="0"')
                    raw = raw.replace(b'id="2" zOrder="0" numberingType="NONE" textWrap="TOP_AND_BOTTOM"',
                                      b'id="2" zOrder="0" numberingType="NONE" textWrap="IN_FRONT_OF_TEXT"')
                    assert b'id="2" zOrder="0" numberingType="NONE" textWrap="IN_FRONT_OF_TEXT"' in raw
                else:
                    raw = raw.replace(b'treatAsChar="0"', b'treatAsChar="1"', 1)
                    assert b'treatAsChar="1"' in raw
            out.writestr(copy.copy(entry), raw)

with zipfile.ZipFile(os.environ['ONEDIT_FILE']) as z:
    # Change exactly the tab metadata. No styles, controls or source text
    # are otherwise changed between the positive and negative examples.
    section = 'Contents/section0.xml'
    xml = z.read(section)
    assert b'<hp:t>' in xml
    for name, width, leader in [('default', 0, 0), ('width', 1200, 0), ('leader', 0, 2)]:
        tag = f'<hp:t><hp:tab width="{width}" leader="{leader}" type="1"/>'.encode()
        amended = xml.replace(b'<hp:t>', tag, 1)
        with zipfile.ZipFile(base / ('tab-' + name + '.hwpx'), 'x') as out:
            for entry in z.infolist():
                out.writestr(copy.copy(entry), amended if entry.filename == section else z.read(entry))

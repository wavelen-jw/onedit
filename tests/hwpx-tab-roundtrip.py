"""Run with python3 tests/hwpx-tab-roundtrip.py. Only synthetic data in memory."""
import io
from pathlib import Path
import subprocess
import unittest
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SECTION = 'Contents/section0.xml'
TAB = b'<hp:tab width="0" leader="0" type="1"/>'
NODE = """
import fs from 'node:fs'
import {HwpDocument as H, initSync} from './development/core/rhwp.js'
initSync({module:fs.readFileSync('./development/core/rhwp_bg.wasm')})
const input=fs.readFileSync(0)
const doc=input.length ? H.openExternalDocument(input,'hwpx') : H.createEmpty()
if (!input.length) {
  doc.createBlankDocument()
  doc.insertText(0,0,0,'BODY')
  doc.splitParagraph(0,0,4)
  const t=JSON.parse(doc.createTable(0,1,0,2,2))
  for (const [i,s] of ['A1','B1','A2','B2'].entries())
    doc.insertTextInCell(0,t.paraIdx,t.controlIdx,i,0,0,s)
}
process.stdout.write(doc.exportHwpx())
doc.free()
"""


def export(data=b''):
    return subprocess.check_output(['node', '--input-type=module', '-e', NODE],
                                   cwd=ROOT, input=data)


def fixture(seed, tab):
    result = io.BytesIO()
    with ZipFile(io.BytesIO(seed)) as source, ZipFile(result, 'w') as out:
        for item in source.infolist():
            data = source.read(item)
            if item.filename == SECTION:
                for key, text in zip(['BODY', 'A1', 'B1', 'A2', 'B2'], EXPECTED):
                    data = data.replace(b'>' + key.encode() + b'<',
                                        b'>' + text.encode().replace(b'\t', tab) + b'<')
            out.writestr(item, data)
    return result.getvalue()


EXPECTED = ['BODY\t행정\tZ', 'A1\t행정\tZ', '\tB1\t', '\t', 'B2\t\tX']


class TabRoundtrip(unittest.TestCase):
    def check_xml(self, data):
        with ZipFile(io.BytesIO(data)) as archive:
            self.assertIsNone(archive.testzip())
            root = ET.fromstring(archive.read(SECTION))
        self.assertEqual(len(root.findall('.//{*}t/{*}tab')), 9)

        def read(p):
            return ''.join((t.text or '') + ''.join('\t' + (x.tail or '') for x in t)
                           for t in p.findall('./{*}run/{*}t'))

        cells = root.findall('.//{*}tc/{*}subList/{*}p')
        self.assertEqual([read(root.find('{*}p')), *map(read, cells)], EXPECTED)

    def test_body_and_cells(self):
        seed = export()
        for tab in (b'\t', TAB):
            with self.subTest(tab=tab):
                saved = export(fixture(seed, tab))
                self.check_xml(saved)
                self.check_xml(export(saved))


if __name__ == '__main__':
    unittest.main()

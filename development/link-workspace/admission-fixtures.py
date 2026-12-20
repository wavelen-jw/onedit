"""Construct single-change packages in memory from a blank Onedit test document."""
import sys
from base64 import b64encode
from io import BytesIO
from zipfile import ZIP_DEFLATED, ZipFile
with ZipFile(BytesIO(sys.stdin.buffer.read())) as source:
    sample = {key: source.read(key) for key in source.namelist()}

def save(label, files):
    result = BytesIO()
    with ZipFile(result, 'w', compression=ZIP_DEFLATED) as archive:
        for key, value in files.items():
            archive.writestr(key, value)
    print(label, b64encode(result.getvalue()).decode('ascii'))

def withrefs(items):
    d = sample.copy()
    d['Contents/content.hpf'] = d['Contents/content.hpf'].replace(b'</opf:manifest>', items.encode() + b'</opf:manifest>')
    return d

def put(label, member, old, val):
    obj = sample.copy()
    s = obj[member]
    assert old in s
    obj[member] = s.replace(old, val + old, 1)
    save(label, obj)

save('clean', sample)
b = '<hh:bullets itemCnt="1"><hh:bullet id="1" char="●" useImage="1"><hc:img binaryItemIDRef="" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/></hh:bullet></hh:bullets>'.encode()
for label, v in [('bullet', b), ('blank-bullet', b.replace('●'.encode(), b'')), ('absent-image', b.replace(b'IDRef=""', b'IDRef="missing"'))]:
    put(label, 'Contents/header.xml', b'</hh:refList>', v)
for label, v in [('empty-pic', b'<hp:pic><hc:img binaryItemIDRef=""/></hp:pic>'), ('dangling', b'<hc:img binaryItemIDRef="missing"/>'), ('foreign-ole', b'<hp:ole objectType="LINK" hasMoniker="1" binaryItemIDRef="ole1"/>')]:
    put(label, 'Contents/section0.xml', b'</hp:run>', v)

stubs = {'Scripts/headerScripts.js': 'var Documents = XHwpDocuments;\r\nvar Document = Documents.Active_XHwpDocument;\r\n'.encode('utf-16le'), 'Scripts/sourceScripts.js': 'function OnDocument_New()\r\n{\r\n\t//todo : \r\n}\r\n'.encode('utf-16le')}
stubref = ''.join(('<opf:item id="' + i + '" href="' + n + '" media-type="application/x-javascript ;charset=utf-16"/>' for i, n in zip(['headersc', 'sourcesc'], stubs)))
for label in ['scaffold', 'changed-code', 'single-script', 'extra-script', 'missing-metadata', 'wrong-encoding']:
    d = withrefs(stubref if label != 'missing-metadata' else '')
    d.update(stubs)
    if label == 'changed-code':
        d['Scripts/sourceScripts.js'] += 'x'.encode('utf-16le')
    if label == 'single-script':
        del d['Scripts/headerScripts.js']
    if label == 'extra-script':
        d['Scripts/other.js'] = b'not executable'
    if label == 'wrong-encoding':
        d['Scripts/headerScripts.js'] = d['Scripts/headerScripts.js'][::2]
    save(label, d)

for label in ['bad-emf', 'bad-pdf', 'fake-ole']:
    ext = 'emf' if label == 'bad-emf' else 'ole'
    path = 'BinData/image1.' + ext
    d = withrefs(f'<opf:item id="image1" href="{path}" media-type="{('image/emf' if ext == 'emf' else 'application/ole')}" isEmbeded="1"/>')
    d[path] = bytes(100) if label != 'bad-pdf' else b'%PDF-1.4\n%%EOF'
    save(label, d)
d = sample.copy()
d['../non-file'] = b'blocked'
save('path', d)

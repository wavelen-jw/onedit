import type { RhwpAdapter } from './adapter.js';
import { toCoreCharacter } from './formatting.js';
// Keep the report composition canvas independent from ordinary New/Open.
// Values are HWPUNITs from the saved A4 page definition, not CSS pixels.
const defaults = {
  document: {
    fontSize: 10,
    pageMargins: {
      marginTop: 5668, marginBottom: 4252,
      marginLeft: 8504, marginRight: 8504,
      marginHeader: 4252, marginFooter: 4252, marginGutter: 0,
    },
  },
  markdown: {
    fontSize: 15,
    pageMargins: {
      marginTop: 4252, marginBottom: 4252,
      marginLeft: 5669, marginRight: 5669,
      marginHeader: 2835, marginFooter: 2835, marginGutter: 0,
    },
  },
} as const;
/** Only a newly-created, isolated blank document. Never run on opened bytes. */
export function initializeBlankDocument(adapter: RhwpAdapter, kind: keyof typeof defaults = "document") {
  const {pageMargins, fontSize} = defaults[kind];
  const p = {kind:'body',sec:0,para:0,offset:0} as const;
  if (adapter.doc.getParagraphCount(0) !== 1 || adapter.text(p) !== '')
    throw Error('빈 문서 기본 서식의 대상이 다릅니다.');
  adapter.call('setPageDef', 0, JSON.stringify(pageMargins));
  const actual = adapter.readModel('getPageDef', 0);
  if (Object.entries(pageMargins).some(([key, value]) => actual[key as keyof typeof pageMargins] !== value))
    throw Error('새 문서의 용지 여백 기본값이 일치하지 않습니다.');
  adapter.format(p, 0, toCoreCharacter({fontFamily:'함초롬바탕',fontSize}));
}

import type { CellPathEntry, PaintedRun, Props } from "./model.js";
import type { CoreCursor } from "./core-owner-reads.js";
import type { ListCatalog } from "./paragraph-lists.js";
import type { StyleRow } from "./style-definitions.js";
import type { SearchHit } from "./integration/a-search.js";
import type { ZoneFormat } from "./cell-block-scope.js";
import type { LayoutNode } from "./markdown-compose.js";
import type { PageNumberState } from "./page-number.js";
import type { NoteKind, NoteTarget } from "./notes.js";
import type { OutlineEntry } from "./outline-navigation.js";

type LineInfo = {lineIndex:number; lineCount:number; charStart:number; charEnd:number};
type StyleRef = Pick<StyleRow,"id"|"name">;
type NoteInfo = {texts:string[]; paraCount:number; totalTextLen:number; editableFrom?:number[]};
type Picture = {
  treatAsChar:boolean; textWrap:string; width:number; height:number;
  horzOffset:number; vertOffset:number; horzRelTo:string; vertRelTo:string;
  horzAlign:string; vertAlign:string; rotationAngle:number; horzFlip:boolean; vertFlip:boolean;
  cropLeft:number; cropTop:number; cropRight:number; cropBottom:number; hasCaption:boolean;
  [extra:string]:unknown;
};
type Header = {exists:false} | {exists:true;kind:"header"|"footer";applyTo:number;
  paraIndex:number;controlIndex:number;paraCount:number};
type PageNote = {sectionIdx:number;paraIdx:number;controlIdx:number} &
  ({sourceType:"body"} | {sourceType:"table";cellPath:CellPathEntry[];innerControlIdx:number});

// Wire fields consumed by editor readers. Domain-specific preconditions
// (live owner, mutable range, supported formatting) stay with their callers.
export type CoreEditorReads = {
  getPageTextLayout:{runs:PaintedRun[]};
  getPageRenderTree:LayoutNode;
  getPageOfPosition:{ok:boolean;page:number};
  getLineInfo:LineInfo;
  getLineInfoInCell:LineInfo;
  getWordEnd:number|null;
  getWordStarts:number[];
  getCaretStops:number[];
  getSectionStarts:number[];
  getTextFileUnicode:string;
  getCharIndexAtStreamPos:{charIndex:number};
  getParaBounds:{start:number;end:number;selectStart:number};
  getFloatingDropAnchor:{sec:number;para:number};
  getQuickIndentAdvance:number;
  getDocumentInfo:{pageCount:number;sectionCount:number;version:string;encrypted:boolean;fontsUsed:string[];
    hwpxHasTrackedChanges?:boolean;hwpxUnreadableSection?:number};
  getHyperlinkContext:{links:{uri:string;text:string;start:number;end:number;zOrder?:number}[]};
  getOutlineNavigation:{outline:OutlineEntry[]};
  searchAllText:SearchHit[];
  moveVertical:CoreCursor & {sectionIndex:number;paragraphIndex:number;charOffset:number;
    preferredX:number;cellIndex?:number;cellPath?:CellPathEntry[]};

  getPictureProperties:Picture;
  getCellPicturePropertiesByPath:Picture;
  getCellTextDirection:number;
  getCellZoneProperties:ZoneFormat|null;
  getCellZonePropertiesByPath:ZoneFormat|null;
  getShapeBBox:{x:number;y:number;w:number;h:number;pageIndex:number};
  getCharShapeSet:Props;
  getParaShapeSet:Record<string,number>;
  getCharPropertiesAt:Props;
  getCellCharPropertiesAt:Props;
  getCellCharPropertiesAtByPath:Props;
  getParaPropertiesAt:Props & {indent:number};
  getCellParaPropertiesAt:Props;
  getCellParaPropertiesByPath:Props;
  getParaPropertiesInHf:Props;
  getParaPropertiesInFootnote:Props;
  getStyleDetail:{charProps:Props & {charShapeId:number};paraProps:Props & {paraShapeId:number}};
  getStyleList:StyleRow[];
  getStyleAt:StyleRef;
  getCellStyleAt:StyleRef;
  getNumberingList:ListCatalog["numbers"];
  getBulletList:ListCatalog["bullets"];
  getSectionDef:{outlineNumberingId:number;defaultTabSpacing:number;pageNum:number;pageNumType:number};
  getColumnDef:{columnCount:number;columnType:number;sameWidth:boolean;spacing:number};
  getPageHide:Record<string,boolean> & {exists:boolean};
  getEditorPageNumbers:PageNumberState;
  getHeaderFooter:Header;
  getHeaderFooterList:{items:{sectionIdx:number;isHeader:boolean;applyTo:number}[]};
  getHeaderFooterEditTarget:{sectionIndex:number;applyTo:number};
  getHeaderFooterParaInfo:{paraCount:number;text:string;charCount:number;plainTextEditable?:boolean};
  getEditorCellNoteInfo:NoteInfo & {kind:NoteKind;placed:boolean;properties:Props[]};
  getEditorCellNoteTargets:NoteTarget[];
  getFootnoteInfo:NoteInfo;
  getNoteEditInfo:{kind:NoteKind;pageNum:number};
  hitTestFootnote:{hit:boolean};
  hitTestInFootnote:{hit:false}|{hit:true;footnoteIndex:number;fnParaIndex:number};
  getPageFootnoteInfo:PageNote;
};

import {toCoreCharacter,toCoreParagraph} from './formatting.js';

const squareSubtitle = {text:'□',size:16,font:'함초롬돋움',color:'#17365D',bold:true,cells:0} as const;
const body1 = {text:'○',size:15,font:'함초롬바탕',before:10,cells:2} as const;
const body2 = {text:'-',size:15,font:'함초롬바탕',before:5,cells:4} as const;
const title = {text:'',size:20,font:'함초롬돋움',underline:true,alignment:'center'} as const;

/** One supported block vocabulary shared by slash commands and report import. */
export const reportBlockPresets = {
  subtitle:{...squareSubtitle,before:15},
  slashSubtitle:{...squareSubtitle,before:12},
  section:{text:'',size:18,font:'함초롬돋움',before:15,color:'#17365D',bold:true,cells:0},
  subsection:{text:'□',size:16,font:'함초롬돋움',before:12,color:'#284E7A',bold:true,cells:1},
  body1,
  body2,
  symbolBody:{...body1,cells:1},
  symbolDetail:{...body2,cells:2},
  reference1:{text:'*',size:12,font:'맑은 고딕',before:3,cells:6},
  reference2:{text:'※',size:12,font:'맑은 고딕',before:3,cells:6},
  title,
  slashTitle:{...title,bold:true},
  text:{text:'',size:15,font:'함초롬바탕',before:0,cells:0},
} as const;
export type ReportBlockRole=keyof typeof reportBlockPresets;
export const slashReportRoles=['slashSubtitle','body1','body2','reference1','reference2','slashTitle'] as const;
export function reportBlockFormat(role:ReportBlockRole,prefixOverride?:string,defaultAlignment:"left"|"justify"="left"){
  const spec=reportBlockPresets[role];
  const character=toCoreCharacter({fontFamily:spec.font,fontSize:spec.size,textColor:'color'in spec?spec.color:'#000000',bold:'bold'in spec&&spec.bold,underline:'underline'in spec&&spec.underline,italic:false,strikethrough:false});
  // Shared real hanging indentation, including wrapped continuation lines.
  // Leading inset is literal U+0020 spaces, never a paragraph left margin.
  // The command measures this whole prefix only for wrapped-line hanging.
  const paragraph=toCoreParagraph({alignment:'alignment'in spec?spec.alignment:defaultAlignment,marginLeft:0,marginRight:0,indent:0,spacingBefore:'before'in spec?spec.before:0,spacingAfter:0,lineSpacing:160,lineSpacingType:'Percent',headType:'None',numberingId:0,paraLevel:0});
  const marker=prefixOverride??(spec.text?spec.text+' ':'');
  const prefix=marker?' '.repeat('cells'in spec?spec.cells:0)+marker.trimStart():'';
  return {character,paragraph,prefix};
}

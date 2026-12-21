// Bidi_Control only. Keep ordinary RTL letters and combining marks.
export const documentFilename=(name:string)=>name.replace(/\p{Bidi_Control}/gu,'');

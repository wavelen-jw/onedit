const plainTextPasteLimits = Object.freeze({ characters: 1_000_000, paragraphs: 2_000 });
export function assertPlainTextPasteBudget(text: string) {
  if (text.length > plainTextPasteLimits.characters * 2)
    throw Error("일반 텍스트 붙여넣기 크기 제한은 1,000,000자입니다.");
  // No string shorter than this can exceed either budget, even all LF.
  if (text.length < plainTextPasteLimits.paragraphs) return;
  if (text.length <= plainTextPasteLimits.characters) {
    let count = 1;
    for (const _ of text.matchAll(/\r\n?|\n/g)) {
      if (++count > plainTextPasteLimits.paragraphs)
        throw Error("일반 텍스트 붙여넣기는 2,000개 문단 이하만 지원합니다.");
    }
    return;
  }
  let characters = 0, paragraphs = 1;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i), next = text.charCodeAt(i + 1);
    // Count normalized Unicode characters without allocating normalized text or
    // a line array. CRLF becomes the same single newline used by apply().
    if (unit === 13 && next === 10) i++;
    else if (unit >= 0xd800 && unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) i++;
    if (++characters > plainTextPasteLimits.characters)
      throw Error("일반 텍스트 붙여넣기 크기 제한은 1,000,000자입니다.");
    if ((unit === 10 || unit === 13) && ++paragraphs > plainTextPasteLimits.paragraphs)
      throw Error("일반 텍스트 붙여넣기는 2,000개 문단 이하만 지원합니다.");
  }
}


export function checkPasteWork(data:{text:string;html?:string;markdown?:unknown}){
  assertPlainTextPasteBudget(data.text);
  if(typeof data.markdown==='string'&&data.markdown!==data.text)assertPlainTextPasteBudget(data.markdown);
  if(data.html && data.html.length >= 4001 * 2){
    let breaks=0;
    // Do not count custom elements such as <p-label> as paragraph tags.
    for(const _ of data.html.matchAll(/<(?:br|p|li|tr|div)(?=[\s/>]|$)/gi))
      if(++breaks>4000)throw Error('붙여넣을 HTML의 문단 수가 너무 많습니다.');
  }
}

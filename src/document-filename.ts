// Bidi_Control only. Keep ordinary RTL letters and combining marks.
export const documentFilename=(name:string)=>name.replace(/\p{Bidi_Control}/gu,'');

export function hwpxName(name: string) {
  const value = documentFilename(name).trim();
  if (!value || /^\.(hwpx|hwp)$/i.test(value))
    throw Error("파일 이름을 입력하세요.");
  if (/[<>:"\\/|?*\x00-\x1f\x7f]/.test(value))
    throw Error('파일 이름에는 < > : " / \\ | ? * 및 제어 문자를 사용할 수 없습니다.');
  if (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(value) || value.endsWith('.'))
    throw Error("예약된 이름이나 마침표로 끝나는 이름은 사용할 수 없습니다.");
  const result = /\.hwpx$/i.test(value)
    ? value
    : value.replace(/\.hwp$/i, "") + ".hwpx";
  if (new TextEncoder().encode(result).length > 255)
    throw Error("파일 이름이 너무 깁니다. 이름을 줄여 주세요.");
  return result;
}

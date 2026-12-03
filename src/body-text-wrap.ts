/** Native object modes shared by the table, picture and textbox drafts. */
export const bodyTextWrapOptions = [
  ['Square', '어울림'],
  ['TopAndBottom', '자리 차지'],
  ['BehindText', '글 뒤로'],
  ['InFrontOfText', '글 앞으로'],
] as const;

export function isBodyTextWrap(value: unknown): value is typeof bodyTextWrapOptions[number][0] {
  return bodyTextWrapOptions.some(([mode]) => mode === value);
}

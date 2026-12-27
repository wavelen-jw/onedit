// Only the editor deployment may opt in. No URL, user setting, document or
// Host message can turn a missing test font server into a network probe.
export function restrictedFontsEnabled(doc:Document|undefined=globalThis.document) {
  const tags=doc?.head?.querySelectorAll<HTMLMetaElement>('meta[name="onedit-test-fonts"]');
  return tags?.length===1 && tags[0].content==='restricted-v1';
}

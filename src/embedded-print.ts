// An admission belongs to one connected editor. Never put proof or document
// bytes on the DOM. Changing the session invalidates any preparing surface.
export type PrintGrant={ready():boolean;authorize():Promise<void>};
const sessions=new WeakMap<Document,PrintGrant>();
export const printGrant=(doc:Document)=>sessions.get(doc);
export function setPrintGrant(doc:Document,grant?:PrintGrant){
 if(grant)sessions.set(doc,grant);else sessions.delete(doc);
 doc.dispatchEvent(new Event('onedit:print-state'));
}

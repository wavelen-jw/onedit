export function validOrigin(o:string){
 try{const u=new URL(o);return u.origin===o&&(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))}
 catch{return false}
}

// Only deployment HTML supplies the configured origins. A valid entry makes
// the frame eligible for the editor UI. Session admission remains separate.
export function configuredHostOrigins(doc:Document) {
 const tag=doc.querySelector<HTMLMetaElement>('meta[name="onedit-host-origins"]');
 return tag?.content.split(/\s+/).filter(validOrigin);
}

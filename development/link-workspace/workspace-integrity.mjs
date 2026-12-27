// Importing these pins must not instantiate the editor or compile Core.
import {createHash} from 'node:crypto';
import {closeSync,openSync,readSync} from 'node:fs';

export const wasmSha='b43aa6da757927a6bf176cb168977c3fb08aea497885bebc9e3f11765ede4c91';
export const sha=data=>createHash('sha256').update(data).digest('hex');

// The launcher checks all files, including both copies of the selected WASM.
// Share one scratch buffer across files. Never retain a whole archive or
// return unverified bytes to an HTTP client.
export function fileDigest(file,buffer){
  const hash=createHash('sha256');
  const fd=openSync(file,'r');
  try{
    let n;
    while((n=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,n));
    return hash.digest('hex');
  }finally{closeSync(fd)}
}

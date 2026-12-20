// QA client for the real standalone gateway. No external URLs, config files or
// workspace keys on disk. Explicit synthetic/public input only.
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import https from 'node:https';
import assert from 'node:assert/strict';
import {pin} from './workspace-assets.mjs';
import {sha} from './workspace-integrity.mjs';
const {ws:Client}=createRequire(import.meta.url)('./app/node_modules/playwright-core/lib/utilsBundle.js');

export function workspaceClient(launcher,ca){
  const url=new URL(launcher),origin=url.origin,secure=url.protocol==='https:';
  assert.equal(url.hostname,'127.0.0.1');
  assert.equal(secure,!!ca);
  const transport=secure?https:http,controller=url.hash.slice('#workspace='.length);
  const agent=new transport.Agent({keepAlive:true,maxSockets:40,ca});
  const sockets=new Set();
  function post(path,ticket,extra={},body){
    return new Promise((resolve,reject)=>{
      const headers={origin,authorization:'Bearer '+ticket,'x-onedit-room':'1',
        'content-length':body?.length??0,...extra};
      const req=transport.request(origin+path,{method:'POST',agent,headers,ca},res=>{
        const data=[];
        res.on('data',b=>data.push(b));
        res.on('error',reject);
        res.on('end',()=>resolve({status:res.statusCode,h:res.headers,data:Buffer.concat(data)}));
      });
      req.on('error',reject);
      req.setTimeout(60000,()=>req.destroy(Error('CLIENT_TIMEOUT')));
      req.end(body);
    });
  }
  const shared=(r,path,key,headers,bytes)=>post('/r/'+r.id+'/shared/'+path,key,headers,bytes);
  function check(res,status=200){
    assert.equal(res.status,status,'HTTP '+res.status+' expected '+status);
    return res;
  }
  async function create(bytes){
    const r=JSON.parse(check(await post('/workspace/new',controller),201).data);
    r.sha=sha(bytes);
    r.invite=check(await shared(r,'start',r.owner,{'x-name':'test.hwpx','x-sha':r.sha},bytes),201).data.toString();
    return r;
  }
  async function ticket(r,owner=false,member=randomBytes(24).toString('hex')){
    const f=check(await shared(r,'document',owner?r.owner:r.invite,{'x-member':member}));
    assert.equal(sha(f.data),f.h['x-sha']);
    return {ticket:f.h['x-ticket'],fileSha:f.h['x-sha'],member,length:f.data.length};
  }
  function wait(s,kind,ms=30000){
    return new Promise((resolve,reject)=>{
      function end(err,value){
        clearTimeout(timer);s.off('data-message',onMessage);s.off('close',onClose);
        if(err)reject(err);else resolve(value);
      }
      const onClose=()=>end(Error('CLOSED_BEFORE_'+kind));
      const onMessage=m=>{
        if(m.type===kind)end(null,m);
        else if(m.type==='reject')end(Error('Rejected '+m.reason));
      };
      const timer=setTimeout(()=>end(Error('TIMEOUT_'+kind)),ms);
      s.on('data-message',onMessage);
      s.once('close',onClose);
    });
  }
  async function socket(r){
    const s=new Client(origin.replace(/^http/,'ws')+'/r/'+r.id+'/live',{
      origin,ca,perMessageDeflate:false,handshakeTimeout:30000});
    sockets.add(s);
    s.on('close',()=>sockets.delete(s));
    s.on('message',raw=>s.emit('data-message',JSON.parse(raw.toString())));
    await once(s,'open');
    s.on('error',()=>{});
    return s;
  }
  const enter=(s,t,last=0,edition=0)=>s.send(JSON.stringify({
    type:'enter',ticket:t.ticket,fileSha:t.fileSha,last,edition,app:pin.app}));
  async function join(r,t={ticket:r.owner,fileSha:r.sha},last=0,edition=0){
    const s=await socket(r);
    const ready=wait(s,'ready',60000);
    enter(s,t,last,edition);
    const msg=await ready;
    assert.equal(msg.room,r.id);
    assert.equal(msg.fileSha,t.fileSha);
    s.actor=msg.actor;
    s.room=msg.room;
    return {s,msg};
  }
  const submit=(s,action,edition=0)=>s.send(JSON.stringify({type:'submit',room:s.room,edition,action}));
  const headers=(r,revision,edition=0)=>({'x-source':r.sha,'x-revision':String(revision),
    'x-session':r.id,'x-edition':String(edition)});
  const save=(r,revision,edition=0)=>shared(r,'save',r.owner,headers(r,revision,edition));
  function close(){for(const s of sockets)s.terminate();agent.destroy()}
  return {post,check,create,shared,ticket,join,wait,submit,save,headers,socket,enter,close};
}
export function write(actor,serial,base,target,text,right=target+'@0'){
  const id=actor+'.'+serial;
  return {type:'write',id,group:id,actor,base,target,text,left:null,right,cut:[]};
}

// Runs in a separate process. Chrome and the measurement driver are not included.
import {startWorkspace} from '../workspace-server.mjs';
import {pin} from '../workspace-assets.mjs';
import {once} from 'node:events';
const [msg]=await once(process,'message');
const server=await startWorkspace(msg.folder,{...msg.options,n:msg.n});
function sample(){
 const cpu=process.cpuUsage(),usage=process.resourceUsage();
 return {assets:server.runtimeStats(),rooms:server.active,time:performance.now(),cpu:cpu.user+cpu.system,rss:process.memoryUsage.rss(),peak:usage.maxRSS*1024};
}
const ready=sample();
process.on('message',async m=>{
 if(m==='stats')process.send(sample());
 if(m==='finish'){
  await server.close();process.exitCode=0;process.disconnect();
 }
});
process.on('disconnect',()=>{if(process.exitCode!==0)process.exit(1)});
process.send({ready,launcher:server.launcher,pin});

import {noticeInputs} from './build-inputs.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {esbuild} from './prepare-build-tools.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function bundleDevelopment(root,out,source,runtime,published=out){
 const coreFile=runtime.files['rhwp.js']+'-rhwp.js',assets=path.join(out,'assets');await fs.mkdir(assets,{recursive:true});
 // Never bundle wasm-bindgen's singleton closure into the UI/shared chunks.
 // The byte-exact hash-named glue still receives a private UUID per instance.
 await fs.copyFile(path.join(root,'development/core/rhwp.js'),path.join(assets,coreFile));
 const wasmFile=runtime.files['rhwp_bg.wasm']+'-rhwp_bg.wasm';
 await fs.copyFile(path.join(root,'development/core/rhwp_bg.wasm'),path.join(assets,wasmFile));
 const entries=['core-early','workspace-startup','ui','interaction','core-runtime','font-provider','verified-asset-cache','cursor-model-memo'];
 // esbuild records outdir in output names and inter-chunk edges. Plan for
 // the final directory, but write exclusively to this build's staging tree.
 const publishedAssets=path.join(published,'assets');
 const {version}=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
 if(typeof version!=='string'||!version.trim())throw Error('Missing Onedit release version');
 // Embed legal text in the running bundle. Hosts need not expose filesystem paths.
 const marked=(await fs.readFile(path.join(root,'src/vendor/marked.js'),'utf8')).match(/marked v([0-9.]+) /)?.[1];
 if(!marked)throw Error('Missing Marked version');
 const notices={marked};
 for(const file of noticeInputs){
   const text=await fs.readFile(path.join(root,file),'utf8');
   if(!text.trim())throw Error('Empty notice: '+file);
   if(file==='licenses/WASM-DEPENDENCY-NOTICES.json'){
     const packages=JSON.parse(text);
     const core=packages.find(d=>d.name==='rhwp');
     if(!core?.version||core.declaredLicense!=='MIT')throw Error('Check RHWP notice');
     notices.rhwp=core.version;
     notices[file]=packages.map(d=>d.name+' '+d.version+' · '+d.declaredLicense).join('\n');
   }else notices[file]=text;
 }
 const options={define:{__ONEDIT_NOTICES__:JSON.stringify(notices),__ONEDIT_VERSION__:JSON.stringify(version)},absWorkingDir:root,entryPoints:Object.fromEntries(entries.map(name=>[name,'rhwp-entry:'+name])),bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',outdir:publishedAssets,entryNames:source+'-[name]-[hash]',chunkNames:source+'-chunk-[hash]',minifyWhitespace:true,minifySyntax:true,keepNames:true,sourcemap:false,metafile:true,write:false,legalComments:'none',plugins:[{
  name:'exact-private-core',setup(build){
   // A canonical virtual module path keeps chunk identities independent of the
   // temporary tsc/output directory while consuming the exact checked JS emit.
   build.onResolve({filter:/.*/},args=>{
    if(args.path.startsWith('rhwp-entry:'))return{path:'/src/'+args.path.slice(11)+'.js',namespace:'rhwp-compiled'};
    if(args.namespace!=='rhwp-compiled')return;
    const resolved=path.posix.resolve(path.posix.dirname(args.importer),args.path);
    if(resolved==='/development/core/rhwp.js')return{path:'./'+coreFile,external:true};
    if(resolved.startsWith('/src/')&&resolved.endsWith('.js'))return{path:resolved,namespace:'rhwp-compiled'};
    throw Error('Unexpected bundled import: '+args.path);
   });
   build.onLoad({filter:/.*/,namespace:'rhwp-compiled'},async args=>{
    let contents=await fs.readFile(path.join(out,args.path.slice(1)),'utf8');
    if(args.path==='/src/inspection.js'){
     const before='"./inspection-worker.js"';
     if(!contents.includes(before))throw Error('Inspection worker URL contract changed');
     contents=contents.replace(before,JSON.stringify('./'+source+'-inspection.js'));
    }
    if(args.path==='/src/core-runtime.js'){
     const before="new URL('../development/core/rhwp.js', import.meta.url)";
     if(!contents.includes(before))throw Error('Private Core glue URL contract changed');
     contents=contents.replace(before,"new URL('./"+coreFile+"', import.meta.url)");
    }
    return{contents,loader:'js'};
   });
  }
 }]};
 const result=await esbuild.build(options);
 const worker=await esbuild.build({...options,splitting:false,entryPoints:{inspection:"rhwp-entry:inspection-worker"},entryNames:source+"-[name]"});
 Object.assign(result.metafile.outputs,worker.metafile.outputs);
 Object.assign(result.metafile.inputs,worker.metafile.inputs);
 for(const file of [...result.outputFiles,...worker.outputFiles]){
  if(path.dirname(file.path)!==publishedAssets)throw Error('Unexpected bundle output: '+file.path);
  await fs.writeFile(path.join(assets,path.basename(file.path)),file.contents,{flag:'wx'});
 }
 const emitted={};
 for(const [name,info] of Object.entries(result.metafile.outputs)){
  if(!info.entryPoint)continue;
  const base=path.basename(info.entryPoint,'.js');
  if(entries.includes(base))emitted[base]=path.relative(published,path.resolve(root,name)).replaceAll(path.sep,'/');
 }
 if(entries.some(name=>!emitted[name]))throw Error('Bundle entry missing');
 // Preserve existing internal inspection paths with facades to the SAME modules,
 // not duplicate compiled Interaction/WeakMap/font-provider copies.
 for(const name of entries)await fs.writeFile(path.join(out,'src',name+'.js'),`export * from ${JSON.stringify('../'+emitted[name])};\n`);
 let html=await fs.readFile(path.join(out,'index.html'),'utf8');
 // Put the public brand image through the same manifest and hash checks
 // as versioned CSS. Neither HTML nor arbitrary public/* files become cacheable.
 const logo=html.match(/src="(public\/brand\/onai-work-([a-f0-9]{16})\.png)"/);
 if(!logo)throw Error('Missing versioned editor logo');
 const logoBytes=await fs.readFile(path.join(out,logo[1]));
 const logoHash=sha(logoBytes);
 if(!logoHash.startsWith(logo[2]))throw Error('Editor logo fingerprint mismatch');
 const logoAsset='assets/'+logoHash+'-onai-work.png';
 await fs.writeFile(path.join(out,logoAsset),logoBytes);
 html=html.replace(logo[0],'src="'+logoAsset+'"');
 // Preload only static dependencies of the small public loader. In
 // particular do not preload WASM itself, fonts or dynamic UI imports.
 const early=new Set();
 function trace(file){
  for(const dep of result.metafile.outputs[file].imports){
   if(dep.external || dep.kind!=='import-statement' || early.has(dep.path))continue;
   early.add(dep.path);
   trace(dep.path);
  }
 }
 for(const [file,info] of Object.entries(result.metafile.outputs)){
  if(info.entryPoint?.endsWith('/core-early.js'))trace(file);
 }
 const links=[...early].map(file=>{
  const url=path.relative(published,path.resolve(root,file)).replaceAll(path.sep,'/');
  if(!/^assets\/[a-zA-Z0-9_-]+\.js$/.test(url))throw Error('Unexpected startup dependency');
  return '<link rel="modulepreload" href="'+url+'" />';
 });
 html=html.replace('    <script type="module" async',links.map(x=>'    '+x+'\n').join('')+'    <script type="module" async');
 for(const name of ['core-early','workspace-startup','ui']){const old='src/'+name+'.js';if(!html.includes(old))throw Error('HTML entry missing: '+old);html=html.replaceAll(old,emitted[name]);}
 for(const file of ['style.css','workspace-ui.css']){const bytes=await fs.readFile(path.join(out,file)),rel='assets/'+sha(bytes)+'-'+file;await fs.writeFile(path.join(out,rel),bytes);html=html.replace('href="'+file+'"','href="'+rel+'"');}
 const files={};for(const name of(await fs.readdir(assets)).sort())files['assets/'+name]=sha(await fs.readFile(path.join(assets,name)));
 if(!html.includes('</head>')) throw Error('Report build identity has no HTML head');
 html=html.replace('</head>',`<meta name="onedit-report-build" content="${files[emitted.ui]}" data-product="${source}">\n</head>`);
 await fs.writeFile(path.join(out,'index.html'),html);
 await fs.writeFile(path.join(out,'asset-manifest.json'),JSON.stringify({version:1,app:source,files},null,2)+'\n');
 const meta={...result.metafile}; // Build-local attribution, not shipped script/source maps.
 await fs.writeFile(path.join(out,'bundle-analysis.json'),JSON.stringify({entries:emitted,coreGlue:'assets/'+coreFile,metafile:meta},null,2)+'\n');
 return emitted;
}

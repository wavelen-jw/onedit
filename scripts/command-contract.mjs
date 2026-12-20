// One source of truth for ordinary commands and the data accepted for replay.
// Emit a closed grammar, never executable source derived from a message.
// Unknown types, DOM references and local edit capabilities are not transports.
import ts from 'typescript';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const config=ts.readConfigFile(join(root,'tsconfig.json'),ts.sys.readFile);
const options=ts.parseJsonConfigFileContent(config.config,ts.sys,root).options;
const input=join(root,'src/command-transfer.ts');
const program=ts.createProgram([input],options);
const checker=program.getTypeChecker();
const source=program.getSourceFile(input);
const declaration=source.statements.find(s=>ts.isTypeAliasDeclaration(s)&&s.name.text==='TransferIntent');
const graph=[],index=new Map(), intern=new Map();
function node(t){
  if(index.has(t))return index.get(t);
  index.set(t,-1);
  const spec=describe(t);
  const id=JSON.stringify(spec);
  if(!intern.has(id))intern.set(id,graph.push(spec)-1);
  index.set(t,intern.get(id));
  return index.get(t);
}
function describe(t){
  const f=ts.TypeFlags;
  if(t.isLiteral())return ['=',t.value];
  if(t.flags&f.BooleanLiteral)return ['=',t.intrinsicName==='true'];
  if(t.flags&f.String)return ['string'];
  if(t.flags&f.Number)return ['number'];
  if(t.flags&f.Boolean)return ['boolean'];
  if(t.flags&f.Null)return ['=',null];
  if(t.isUnion()){
    const ids=t.types.filter(v=>!(v.flags&f.Undefined)).map(node);
    return ids.length===1?graph[ids[0]]:['|',...ids];
  }
  if(checker.isArrayType(t))return ['*',node(checker.getTypeArguments(t)[0])];
  if(checker.isTupleType(t))return ['tuple',...checker.getTypeArguments(t).map(node)];
  if(t.symbol?.name==='Uint8Array')return ['bytes'];
  if(!(t.flags&(f.Object|f.Intersection))||t.getCallSignatures().length||
     t.getConstructSignatures().length||t.symbol?.flags&ts.SymbolFlags.Class)return ['never'];
  const fields={},required=[];
  for(const p of checker.getPropertiesOfType(t)){
    fields[p.name]=node(checker.getTypeOfSymbolAtLocation(p,declaration));
    if(!(p.flags&ts.SymbolFlags.Optional))required.push(p.name);
  }
  const value=t.getStringIndexType();
  return ['{}',fields,required,value?node(value):-1];
}
const types=checker.getTypeAtLocation(declaration).types;
const commands={},roots=new Map();
for(const type of types){
  const tag=type.getProperty('type');
  const name=checker.getTypeOfSymbolAtLocation(tag,declaration).value;
  if(!name||typeof name!=='string')throw Error('Expected literal command discriminant');
  if(!roots.has(name))roots.set(name,[]);
  roots.get(name).push(node(type));
}
for(const [name,ids] of roots)commands[name]=ids.length===1?ids[0]:graph.push(['|',...ids])-1;
const result='// Generated from Command by node scripts/command-contract.mjs --write.\n'+
  'export const commandRoots:Readonly<Record<string,number>>='+JSON.stringify(commands,null,2)+';\n'+
  'export const grammar:readonly (readonly unknown[])[]=[\n'+graph.map(s=>'  '+JSON.stringify(s)).join(',\n')+'\n];\n';
const target=join(root,'src/command-contract.generated.ts');
if(process.argv.includes('--write'))writeFileSync(target,result);
else if(readFileSync(target,'utf8')!==result)throw Error('Command union changed. Run node scripts/command-contract.mjs --write');
console.log(Object.keys(commands).length+' command shapes verified');

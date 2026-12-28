import {spawn} from 'node:child_process';
import {createServer as httpServer,request as httpRequest} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProjectEnvironment,projectRoot} from '../../scripts/environment.mjs';
import {isolatedDatabase,openDatabase,prepareUsers,require} from './business-fixture.mjs';
loadProjectEnvironment();
const labState=process.env.NFC_PHONE_LAB_STATE??'.tooling/nfc-e-tls/lab.json';
const gatewayPort=process.env.NFC_PHONE_LAB_STAGE_G==='1'?19453:19443;
const steps=[];let isolated;
if(process.argv.includes('--resume')){const saved=JSON.parse(await readFile(labState,'utf8'));if(!/^auto_praise_acceptance_[a-f0-9]{32}$/.test(saved.database))throw Error('Invalid isolated database');const url=new URL(process.env.DATABASE_URL);url.pathname='/'+saved.database;isolated={name:saved.database,url:url.href};}
else isolated=await isolatedDatabase(process.env.DATABASE_URL,steps);
const db=await openDatabase(isolated.url);
const password=randomBytes(24).toString('base64url'),secret=randomBytes(32).toString('hex');let fixture;
if(process.argv.includes('--resume')){const manager=await db.user.findUniqueOrThrow({where:{username:'manager_a'}});await db.user.update({where:{id:manager.id},data:{passwordHash:await require('bcrypt').hash(password,12)}});fixture={a:{id:manager.merchantId},a1:await db.store.findFirstOrThrow({where:{merchantId:manager.merchantId,name:'A1'}})};}
else fixture=await prepareUsers(db,password);
let child;let offline=false;let loseAck=false;let dropAckCount=0;let disconnectAfterAckLoss=false;let diagnostics='';
const port=gatewayPort+1;const base='http://127.0.0.1:'+port;
async function start(){
 child=spawn(process.execPath,['scripts/start-server.mjs'],{cwd:projectRoot,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,DATABASE_URL:isolated.url,PORT:String(port),APP_BASE_URL:'https://nfc.example',JWT_SECRET:'e-phone-lab-only-'+ 'x'.repeat(40),NODE_ENV:'test',LOG_LEVEL:'error',AUTH_IP_LIMIT:'1000',AUTH_LOGIN_LIMIT:'1000'}});
 child.stdout.on('data',b=>{diagnostics+=b;});child.stderr.on('data',b=>{diagnostics+=b;});
 for(let i=0;i<100;i++){if(child.exitCode!==null){await writeFile('test/reports/nfc-e-startup.log',diagnostics);throw Error('Lab startup failed');}try{if((await fetch(base+'/health/ready')).ok)return;}catch{}await delay(100);}throw Error('Lab startup timeout');
}
async function stop(){if(child&&child.exitCode===null){const closed=new Promise(r=>child.once('exit',r));child.kill();await closed;}}
async function admin(method,path,body){const login=await fetch(base+'/api/admin/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'manager_a',password})});const {accessToken}=await login.json();
 const response=await fetch(base+'/api/admin/nfc/'+path,{method,headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const value=await response.json();if(!response.ok)throw Error(value.code+':'+value.message);return value;}
async function browserAction(action){
 const runner=spawn(process.env.PYTHON_PATH??'python',['test/ui/nfc-phone-browser.py'],{cwd:projectRoot,windowsHide:true,
   env:{...process.env,UI_BASE_URL:base,UI_PASSWORD:password,PYTHONIOENCODING:'utf-8',NFC_BROWSER_ACTION:JSON.stringify(action)},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';runner.stdout.on('data',c=>{stdout+=c;});runner.stderr.on('data',c=>{stderr+=c;});
 const code=await new Promise((resolve,reject)=>{runner.once('error',reject);runner.once('close',resolve);});
 if(code!==0){await writeFile('test/reports/android-stage-e/f-browser-error.log',stderr);throw Error('Phone browser workflow failed');}
 return JSON.parse(stdout);
}
await start();
const gateway=httpsServer({pfx:await readFile('.tooling/nfc-e-tls/server.pfx')},(req,res)=>{
 if(offline){req.socket.destroy();return;}
 const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',()=>{
 const body=Buffer.concat(chunks);const shouldLose=loseAck&&req.url.endsWith('/events')&&body.includes(Buffer.from('verified'));
 const upstream=httpRequest(base+req.url,{method:req.method,headers:{...req.headers,host:'127.0.0.1:'+port}},reply=>{
   if(shouldLose){
     loseAck=false;
     if(reply.statusCode>=200&&reply.statusCode<300){
       reply.resume();reply.on('end',()=>{
         dropAckCount++;
         if(disconnectAfterAckLoss){offline=true;gateway.closeAllConnections();}
         req.socket.destroy();
       });
       return;
     }
   }
   res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
 });upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end();});upstream.end(body);
 });
});
gateway.on('upgrade',(req,socket,head)=>{
 if(offline){socket.destroy();return;}
 const upstream=httpRequest(base+req.url,{headers:req.headers});upstream.on('error',()=>socket.destroy());upstream.on('upgrade',(reply,remote,received)=>{
   socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(reply.headers).map(([k,v])=>k+': '+v+'\r\n').join('')+'\r\n');if(received.length)socket.write(received);if(head.length)remote.write(head);socket.pipe(remote).pipe(socket);socket.on('error',()=>remote.destroy());remote.on('error',()=>socket.destroy());
 });upstream.on('response',reply=>{reply.resume();socket.end('HTTP/1.1 '+reply.statusCode+' Rejected\r\nConnection: close\r\n\r\n');});upstream.end();
});
await new Promise(r=>gateway.listen(gatewayPort,'127.0.0.1',r));
const control=httpServer(async(req,res)=>{try{
 if(req.headers['x-lab-key']!==secret){res.writeHead(403);res.end();return;}
 let text='';for await(const chunk of req){text+=chunk;if(text.length>8192)throw Error('Body too large');}const b=text?JSON.parse(text):{};let result;
 const terminal=await db.nfcTerminal.findFirst({where:{merchantId:fixture.a.id},orderBy:{createdAt:'desc'}});
 if(req.url==='/state')result={offline,terminal:terminal?{id:terminal.id,phase:terminal.phase,revoked:terminal.revoked,activeAttemptId:terminal.activeAttemptId}:null,pairings:await db.nfcPairing.findMany({select:{id:true,pairCode:true,terminalId:true,expiresAt:true}}),tasks:await db.nfcTask.findMany({where:{merchantId:fixture.a.id},select:{id:true,status:true,version:true,slotHeld:true,writeAuthorized:true,targetUrl:true,currentAttemptId:true},orderBy:{createdAt:'desc'}}),events:await db.nfcEvent.count()};
 else if(req.url==='/confirm'){const pairs=await db.nfcPairing.findMany({where:{expiresAt:{gt:new Date()}},orderBy:{expiresAt:'desc'}});const pair=pairs.find(p=>!p.confirmation&&!p.terminalId);if(!pair)throw Error('No pending pairing');result=await admin('POST','pairings/confirm',{requestId:randomUUID(),pairCode:pair.pairCode,merchantId:fixture.a.id,storeIds:[fixture.a1.id],terminalName:'E 手机联调'});}
 else if(req.url==='/task'){if(!terminal)throw Error('No terminal');result=await admin('POST','tasks',{requestId:randomUUID(),merchantId:fixture.a.id,storeId:fixture.a1.id,terminalId:terminal.id,targetUrl:b.url??'https://example.org/e/one',writePolicy:b.overwrite?'OVERWRITE':'EMPTY_ONLY',...(b.overwrite?{overwriteReason:'用户确认的 E 测试卡覆盖'}:{}),expiresAt:new Date(Date.now()+3600000).toISOString()});}
 else if(req.url==='/offline'){offline=!!b.enabled;gateway.closeAllConnections();result={offline};}
 else if(req.url==='/lose-ack'){loseAck=true;disconnectAfterAckLoss=b.disconnect===true;result={armed:true,disconnectAfterAckLoss};}
 else if(req.url==='/faults'){result={offline,loseAck,dropAckCount,disconnectAfterAckLoss};}
 else if(req.url==='/cards'&&gatewayPort===19453)result=await admin('GET','detections');
 else if(req.url==='/card-write'&&gatewayPort===19453){
   if(!/^[A-F0-9]{8,20}$/.test(b.uid??'')||typeof b.sessionId!=='string')throw Error('Invalid card selection');
   result=await admin('POST','cards/'+b.uid+'/write',{requestId:randomUUID(),sessionId:b.sessionId,storeId:fixture.a1.id,targetUrl:'https://example.org/g/live-card',reason:'经用户确认的阶段 G 测试卡'});
 }
 else if(req.url==='/browser'){
   if(!['pair','dispatch','verify'].includes(b.kind)||b.kind==='pair'&&!/^\d{8}$/.test(b.code??''))throw Error('Invalid browser action');
   result=await browserAction(b);
 }
 else if(req.url==='/restart'){await stop();await start();result={ready:true};}
 else if(req.url==='/cancel'){const task=await admin('GET','tasks/'+b.taskId);result=await admin('POST','tasks/'+b.taskId+'/cancel',{requestId:randomUUID(),expectedVersion:task.version,reason:'E 取消测试'});}
 else if(req.url==='/revoke'){const t=await admin('GET','terminals/'+terminal.id);result=await admin('POST','terminals/'+t.id+'/revoke',{requestId:randomUUID(),expectedVersion:t.version,reason:'E 终端撤销测试'});}
 else if(req.url==='/resolve'){const task=await admin('GET','tasks/'+b.taskId);const proof=await db.nfcDetection.findFirst({where:{terminalId:terminal.id},orderBy:{createdAt:'desc'}});result=await admin('POST','tasks/'+task.id+'/resolve',{requestId:randomUUID(),expectedVersion:task.version,action:b.action??'reconcile_matched',detectionId:proof?.id,reason:'用户现场确认原卡读回及移除',terminalStopped:true,tagRemoved:true});}
 else throw Error('Unknown action');
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
 }catch(error){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});
await new Promise(r=>control.listen(gatewayPort+2,'127.0.0.1',r));await mkdir('.tooling/nfc-e-tls',{recursive:true});await writeFile(labState,JSON.stringify({control:'http://127.0.0.1:'+(gatewayPort+2),key:secret,database:isolated.name}));
console.log(JSON.stringify({ready:true,service:'https://localhost:'+gatewayPort,database:isolated.name}));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{void stop().finally(async()=>{gateway.closeAllConnections();gateway.close();control.closeAllConnections();control.close();await db.$disconnect();process.exit(0);});});

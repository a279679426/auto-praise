// Capability probe using the normal KNB SDK. Stops on authorization errors.
// Reads/writes only its own random test key; never reads account information.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
const key = `codex-prefill-capability-${randomUUID()}`;
const events = [];
const out = new URL('../reports/meituan-combined-20261125/', import.meta.url);
await mkdir(out, { recursive: true });
const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/event') {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (body.length > 4096) { res.writeHead(413); res.end(); return; }
    const row = JSON.parse(body);
    events.push(row);
    await writeFile(new URL('bridge-capability.json', out), JSON.stringify({ key, events }, null, 2));
    console.log(JSON.stringify(row));
    res.writeHead(200); res.end('ok'); return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>预填能力测试</title><h1>预填能力测试</h1><pre id="status">加载中</pre><script src="https://s0.meituan.net/bs/knb/v1.9.5/knb.js"></script><script>
const key=${JSON.stringify(key)}, value='codex-capability-only';
function report(stage,r={}) { const row={stage,status:r.status,errorCode:r.errorCode,errno:r.errno,message:r.errorMsg||r.message}; document.querySelector('#status').textContent+=JSON.stringify(row)+'\\n';fetch('/event',{method:'POST',body:JSON.stringify(row)}); }
window.addEventListener('error',e=>report('script-error',{message:e.message}));
if (!window.KNB) report('sdk-missing');
else KNB.ready(function(error){
  if(error) { report('authorization-denied',error);return; }
  report('ready');
  KNB.setStorage({key,value,level:1,success:function(){
    report('write-own-key-success');
    KNB.getStorage({key,success:function(r){
      report(r.value===value?'read-own-key-match':'read-own-key-mismatch');
      KNB.clearStorage({key,success:function(){report('removed-own-key');},fail:function(e){report('remove-own-key-failed',e);}});
    },fail:function(e){report('read-own-key-failed',e);}});
  },fail:function(e){report('write-own-key-denied',e);}});
});
</script>`);
});
server.listen(4179, '127.0.0.1', () => console.log('KNB capability probe on 4179'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { server.close(); server.closeAllConnections(); });

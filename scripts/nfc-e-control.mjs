import {readFile} from 'node:fs/promises';
const config=JSON.parse(await readFile('.tooling/nfc-e-tls/lab.json','utf8'));
const action=process.argv[2];if(!/^(state|confirm|task|offline|lose-ack|faults|browser|restart|cancel|revoke|resolve)$/.test(action))throw Error('Invalid lab action');
const body=process.argv[3]?JSON.parse(await readFile(process.argv[3],'utf8')):{};
const response=await fetch(config.control+'/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Lab-Key':config.key},body:JSON.stringify(body)});
console.log(JSON.stringify(await response.json(),null,2));if(!response.ok)process.exitCode=1;

"""Generate NFC runtime schemas and TypeScript wire types from the reviewed contract."""
from pathlib import Path
import json
ROOT=Path(__file__).resolve().parents[1]
x=json.loads((ROOT/'plan/stage-a/nfc-openapi.json').read_text(encoding='utf-8'))['components']['schemas']
def typ(v):
 if '$ref' in v:return v['$ref'].split('/')[-1]
 if 'const' in v:return json.dumps(v['const'])
 if 'enum' in v:return ' | '.join(json.dumps(i) for i in v['enum'])
 t=v.get('type')
 if t=='object':return '{ '+ '; '.join(json.dumps(k)+('' if k in v.get('required',[]) else '?')+': '+typ(z) for k,z in v.get('properties',{}).items())+' }'
 if 'oneOf' in v or 'anyOf' in v:return ' | '.join('('+typ(i)+')' for i in v.get('oneOf',v.get('anyOf')))
 if t=='array':return '('+typ(v['items'])+')[]'
 return {'string':'string','integer':'number','number':'number','boolean':'boolean','null':'null'}.get(t,'unknown')
out='/* eslint-disable unicorn/no-thenable -- JSON Schema uses then as a keyword. */\n// Generated from plan/stage-a/nfc-openapi.json; run scripts/generate-nfc-contract.py.\n'
out+='export const schemas = '+json.dumps(x,ensure_ascii=False,separators=(',',':'))+';\n'
out+='\n'.join('export type '+k+' = '+typ(v)+';' for k,v in x.items())+'\n'
(ROOT/'apps/server/src/modules/nfc/nfc-contract.ts').write_text(out,encoding='utf-8')

"""独立客户端：仅输出诊断阶段及白名单网络事件。"""
import json
import sys
import time
from pathlib import Path
import frida

ROOT = Path(__file__).resolve().parents[2]
LIVE = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else ROOT / 'test/reports/dianping-ugcwrite-20261123/mumu-loader-fix/runtime/live-events.jsonl'
LIVE.relative_to((ROOT / 'test/reports').resolve())
def emit(value):
    with LIVE.open('a', encoding='utf-8') as output:
        output.write(json.dumps(value, ensure_ascii=False) + '\n')
    print('CODEX_MAPI ' + json.dumps(value, ensure_ascii=False), flush=True)

session = None
try:
    emit({'event': 'connecting'})
    device = frida.get_device_manager().add_remote_device('127.0.0.1:27043')
    emit({'event': 'serverConnected'})
    session = device.attach(int(sys.argv[1]))
    emit({'event': 'attached'})
    bridge = ROOT / '.tooling/frida-env/Lib/site-packages/frida_tools/bridges/java.js'
    source = bridge.read_text(encoding='utf-8') + '\nconst Java = bridge;\n' + (ROOT / 'test/manual/frida-mapi-observe.js').read_text(encoding='utf-8')
    script = session.create_script(source)
    def log(level, message):
        if message.startswith('CODEX_MAPI '):
            try: emit(json.loads(message.split('CODEX_MAPI ', 1)[1]))
            except ValueError: pass
    script.set_log_handler(log)
    def message(value, data):
        if value.get('type') == 'error': emit({'event': 'scriptError', 'errorType': value.get('description', '').split(':', 1)[0][:80]})
    script.on('message', message)
    script.load()
    emit({'event': 'scriptLoaded'})
    time.sleep(20)
except Exception as e:
    emit({'event': 'clientError', 'errorType': type(e).__name__})
    raise SystemExit(1)
finally:
    if session is not None:
        try: session.detach()
        except Exception: pass

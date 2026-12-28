"""仅解密评分埋点域名；业务接口直通，不保存请求正文或凭据。"""
import json
import os
import shlex
import socket
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from android_proxy_state import capture as capture_proxy, restore as restore_proxy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123/score-name-analytics-only'
OUT.mkdir(parents=True, exist_ok=True)
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
SERIAL = '7SQ0221B23036546'
PORT = 18081

def adb(*args):
    if args[0] == 'shell':
        args = ('shell', shlex.join(args[1:]))
    result = subprocess.run([str(ADB), '-s', SERIAL, *args], capture_output=True, encoding='utf-8', errors='replace', timeout=25)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout.strip()

proxy_before = capture_proxy(adb)
before = proxy_before['http_proxy']
if 'tcp:' + str(PORT) in adb('reverse', '--list'):
    raise RuntimeError('测试端口已有映射，停止。')
state = {'previousProxy': before, 'proxyRestored': False, 'reverseRemoved': False, 'published': False, 'saveClicked': False, 'businessTlsIntercepted': False}
proc = None
changed = reversed_port = False
try:
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', PORT))
    proc = subprocess.Popen(['E:/mitmproxy/bin/mitmdump.exe', '--listen-host', '127.0.0.1', '--listen-port', str(PORT), '--allow-hosts', r'^lx[0-9]+\.meituan\.com(:\d+)?$', '--set', 'confdir=C:/Users/hxd/.mitmproxy', '--set', 'flow_detail=0', '--quiet', '-s', str(ROOT / 'test/manual/capture-dianping-scores-addon.py')], env={**os.environ, 'MITM_SCORE_OUT': str(OUT)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(40):
        if proc.poll() is not None:
            raise RuntimeError('抓包进程退出。')
        try:
            with socket.create_connection(('127.0.0.1', PORT), timeout=.2):
                break
        except OSError:
            time.sleep(.25)
    else:
        raise RuntimeError('抓包端口未启动。')
    adb('reverse', 'tcp:' + str(PORT), 'tcp:' + str(PORT))
    reversed_port = True
    adb('shell', 'settings', 'put', 'global', 'http_proxy', '127.0.0.1:' + str(PORT))
    changed = True
    adb('shell', 'am', 'force-stop', 'com.dianping.v1')
    uri = 'dianping://ugcwrite?contenttype=1&refertype=0&referid=k1UqlGO6QTaq0r46&checkdraft=true&dotsource=200&ismodal=true'
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', uri)
    print('已启动仅埋点域名的有限抓包，业务接口直通。', flush=True)
    time.sleep(15)
    adb('shell', 'uiautomator', 'dump', '/sdcard/codex-score-analytics.xml')
    nodes = list(ET.fromstring(adb('shell', 'cat', '/sdcard/codex-score-analytics.xml')).iter('node'))
    state['editorVisible'] = any(n.get('class') == 'android.widget.EditText' and n.get('package') == 'com.dianping.v1' for n in nodes)
    state['ratingLabels'] = [n.get('text') for n in nodes if n.get('text') in ('口味', '环境', '服务')]
    # 不点击保存、发布、评分；等待已显示评分区自身曝光事件上报。
    time.sleep(20)
finally:
    try:
        if changed:
            state['proxyRestored'] = restore_proxy(adb, proxy_before)
    finally:
        try:
            if reversed_port:
                adb('reverse', '--remove', 'tcp:' + str(PORT))
                state['reverseRemoved'] = True
        finally:
            if proc is not None:
                proc.terminate()
                try:
                    proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)
            (OUT / 'session.json').write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
            print(json.dumps(state, ensure_ascii=False), flush=True)

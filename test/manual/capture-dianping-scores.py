"""Bounded phone proxy test, restoring prior Android settings in finally."""
import json
import argparse
import os
import socket
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from android_proxy_state import capture as capture_proxy, restore as restore_proxy

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
OUT = ROOT / 'test/reports/mitmproxy-dianping-20261123'
parser = argparse.ArgumentParser()
parser.add_argument('--https-control', action='store_true')
parser.add_argument('--ca-installed', action='store_true')
parser.add_argument('--fresh-browser-control', action='store_true')
parser.add_argument('--verified-ca', action='store_true')
parser.add_argument('--serial', default='7SQ0221B23036546')
parser.add_argument('--browser-package', default='com.huawei.browser')
parser.add_argument('--login-diagnosis', action='store_true')
parser.add_argument('--run-label')
args = parser.parse_args()
if args.https_control:
    OUT = OUT / 'https-control'
if args.ca_installed:
    OUT = OUT / 'ca-installed'
if args.fresh_browser_control:
    OUT = OUT / 'fresh-browser-control'
if args.verified_ca:
    OUT = OUT / 'verified-ca'
if args.serial.startswith('emulator-'):
    OUT = ROOT / 'test/reports/mitmproxy-dianping-20261123/emulator-system-ca'
if args.serial == '127.0.0.1:16384':
    OUT = ROOT / 'test/reports/mitmproxy-dianping-20261123/mumu-system-ca'
if args.login_diagnosis:
    OUT = OUT / ('login-' + str(int(time.time())))
if args.run_label:
    if not args.run_label.replace('-', '').replace('_', '').isalnum():
        raise ValueError('Run label must contain only letters, digits, hyphens or underscores')
    OUT = OUT / args.run_label
OUT.mkdir(parents=True, exist_ok=True)
PORT = 18080
PHONE = args.serial

def adb(*args):
    if args and args[0] == 'shell':
        args = ('shell', shlex.join(args[1:]))
    r = subprocess.run([str(ADB), '-s', PHONE, *args], capture_output=True, encoding='utf-8', errors='replace', timeout=25)
    if r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout.strip()

proxy_before = capture_proxy(adb)
before = proxy_before['http_proxy']
reverse_before = adb('reverse', '--list')
if 'tcp:' + str(PORT) in reverse_before:
    raise RuntimeError('Chosen reverse port already in use; leave existing mapping unchanged.')
state = {'previousProxy': before, 'port': PORT, 'proxyRestored': False, 'reverseRemoved': False, 'published': False, 'saveClicked': False}
process = None
changed = False
reversed_port = False
try:
    probe = socket.socket()
    try:
        probe.bind(('127.0.0.1', PORT))
    finally:
        probe.close()
    child_env = {**os.environ, 'MITM_SCORE_OUT': str(OUT)}
    process = subprocess.Popen(['E:/mitmproxy/bin/mitmdump.exe', '--listen-host', '127.0.0.1', '--listen-port', str(PORT), '--allow-hosts', r'(^|\.)(dianping\.com|meituan\.com|dpfile\.com|sankuai\.com|meituan\.net)(:\d+)?$|^mitm\.it(:\d+)?$', '--set', 'confdir=C:/Users/hxd/.mitmproxy', '--set', 'flow_detail=0', '--quiet', '-s', str(ROOT / 'test/manual/capture-dianping-scores-addon.py')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW, env=child_env)
    for attempt in range(30):
        if process.poll() is not None:
            raise RuntimeError('mitmdump exited before listening: ' + str(process.returncode))
        try:
            with socket.create_connection(('127.0.0.1', PORT), timeout=0.2):
                break
        except OSError:
            time.sleep(0.25)
    else:
        raise RuntimeError('Proxy did not listen in time')
    adb('reverse', 'tcp:' + str(PORT), 'tcp:' + str(PORT))
    reversed_port = True
    adb('shell', 'settings', 'put', 'global', 'http_proxy', '127.0.0.1:' + str(PORT))
    changed = True
    print('Proxy active; starting bounded editor capture.', flush=True)
    if args.login_diagnosis:
        print('LOGIN_CAPTURE_READY: reproduce login on emulator; no credentials or request bodies are stored.', flush=True)
        for _ in range(18):
            time.sleep(10)
        state['loginObservationCompleted'] = True
        raise SystemExit(0)
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'http://mitm.it/')
    time.sleep(3)
    if args.https_control:
        control_url = 'https://www.dpfile.com/robots.txt'
        if args.fresh_browser_control:
            control_url += '?codex_ca_check=' + str(time.time_ns())
        adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-p', args.browser_package, '-d', control_url)
        time.sleep(7)
        adb('shell', 'uiautomator', 'dump', '/sdcard/window-nfc.xml')
        browser_nodes = list(ET.fromstring(adb('shell', 'cat', '/sdcard/window-nfc.xml')).iter('node'))
        state['browserControlPackages'] = sorted(set(n.get('package', '') for n in browser_nodes))
        state['browserCertificateMessages'] = [n.get('text', '')[:300] for n in browser_nodes if any(t in n.get('text', '') for t in ['证书', '不安全', '隐私错误', '连接不是私密'])]
    uri = 'dianping://ugcwrite?contenttype=1&refertype=0&referid=k1UqlGO6QTaq0r46&checkdraft=true&dotsource=200&ismodal=true'
    adb('shell', 'am', 'force-stop', 'com.dianping.v1')
    adb('shell', 'am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', uri)
    time.sleep(12)
    print('First editor observation complete.', flush=True)
    try:
        adb('shell', 'uiautomator', 'dump', '/sdcard/window-nfc.xml')
        nodes = list(ET.fromstring(adb('shell', 'cat', '/sdcard/window-nfc.xml')).iter('node'))
    except (RuntimeError, ET.ParseError):
        nodes = []
        state['editorUiReadUnavailable'] = True
    state['editorVisibleDuringProxy'] = any(n.get('class') == 'android.widget.EditText' and n.get('package') == 'com.dianping.v1' for n in nodes)
    state['ratingLabelsDuringProxy'] = [n.get('text') for n in nodes if n.get('text') in ['口味', '环境', '服务', '刷新']]
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'dianping://drafts')
    time.sleep(4)
    adb('shell', 'am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', uri)
    time.sleep(10)
    state['captureSequenceCompleted'] = True
finally:
    if changed:
        state['proxyRestored'] = restore_proxy(adb, proxy_before)
    if reversed_port:
        adb('reverse', '--remove', 'tcp:' + str(PORT))
        state['reverseRemoved'] = 'tcp:' + str(PORT) not in adb('reverse', '--list')
    if process is not None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
    (OUT / 'session.json').write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(state, ensure_ascii=False), flush=True)

"""在临时 MuMu 上观察原生网络回调；finally 停止诊断并恢复安全设置。"""
import json
import argparse
import os
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
MANAGER = 'C:/Program Files/Netease/MuMu/nx_main/MuMuManager.exe'
parser = argparse.ArgumentParser()
parser.add_argument('--instance', type=int, choices=(0, 1), default=0)
parser.add_argument('--serial', default='127.0.0.1:16384')
parser.add_argument('--label', default='runtime')
parser.add_argument('--inspect-only', action='store_true')
args = parser.parse_args()
if not re.fullmatch(r'[a-zA-Z0-9_-]+', args.label): raise ValueError('无效记录名称')
if not re.fullmatch(r'127\.0\.0\.1:\d+', args.serial): raise ValueError('只允许本地临时模拟器')
INSTANCE = str(args.instance)
SERIAL = args.serial
SERVER = ROOT / '.tooling/frida-server-17.27.4-android-x86_64'
REMOTE = '/data/local/tmp/codex-frida-server-17.27.4'
PORT = '27043'
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123/mumu-loader-fix' / args.label
OUT.mkdir(parents=True, exist_ok=True)
STATE = {'rootRestored': False, 'forwardRemoved': False, 'serverStopped': False, 'published': False, 'rawNetworkDataSaved': False, 'events': []}

def run(args, timeout=30):
    r = subprocess.run(args, capture_output=True, encoding='utf-8', errors='replace', timeout=timeout)
    dump_ok = 'UI hierchary dumped to:' in r.stdout and 'uiautomator' in ' '.join(args)
    if r.returncode and not dump_ok:
        raise RuntimeError((r.stderr or r.stdout)[:180])
    return r.stdout.strip()

def adb(*args):
    if args[0] == 'shell': args = ('shell', shlex.join(args[1:]))
    return run([str(ADB), '-s', SERIAL, *args])

def manager(*args): return run([MANAGER, *args], 45)

def restart():
    old = adb('shell', 'cat', '/proc/sys/kernel/random/boot_id')
    manager('control', '-v', INSTANCE, 'restart')
    for _ in range(100):
        try:
            run([str(ADB), 'connect', SERIAL], 5)
            if adb('shell', 'cat', '/proc/sys/kernel/random/boot_id') != old and adb('shell', 'getprop', 'sys.boot_completed') == '1': return
        except (RuntimeError, subprocess.TimeoutExpired): pass
        time.sleep(1)
    raise RuntimeError('模拟器重启未完成')

assert SERVER.exists(), '服务器工具尚未准备完成'
info = json.loads(manager('info', '-v', INSTANCE))
if SERIAL != str(info.get('adb_host_ip')) + ':' + str(info.get('adb_port')): raise RuntimeError('实例与ADB端口不匹配')
previous = json.loads(manager('setting', '-v', INSTANCE, '-k', 'root_permission', '-k', 'system_disk_readonly'))
STATE['previousSettings'] = previous
STATE['instance'] = args.instance
STATE['serial'] = SERIAL
if args.inspect_only:
    print(json.dumps({'instance': args.instance, 'serial': SERIAL, 'androidVersion': info.get('android_version'), 'currentSettings': previous, 'plannedRoot': 'true', 'plannedSystemDiskReadOnly': previous['system_disk_readonly'], 'restoreRootTo': previous['root_permission'], 'published': False}, ensure_ascii=False))
    raise SystemExit(0)
if 'tcp:' + PORT in adb('forward', '--list'): raise RuntimeError('诊断端口已被使用')
enabled = forwarded = False
server_pid = None
client = None
try:
    manager('setting', '-v', INSTANCE, '-k', 'root_permission', '-val', 'true')
    enabled = True
    restart()
    adb('root')
    time.sleep(2)
    run([str(ADB), 'connect', SERIAL])
    if 'uid=0' not in adb('shell', 'id'): raise RuntimeError('临时 root 未生效')
    adb('push', str(SERVER), REMOTE)
    adb('shell', 'chmod', '700', REMOTE)
    command = REMOTE + ' -l 127.0.0.1:27042 >/dev/null 2>&1 </dev/null & echo $!'
    server_pid = adb('shell', 'sh', '-c', command).strip()
    if not server_pid.isdigit(): raise RuntimeError('诊断服务 PID 无效')
    time.sleep(1)
    adb('forward', 'tcp:' + PORT, 'tcp:27042')
    forwarded = True
    uri = 'dianping://ugcwrite?contenttype=1&refertype=0&referid=k1UqlGO6QTaq0r46&checkdraft=true&dotsource=200&ismodal=true'
    adb('shell', 'am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', uri)
    time.sleep(5)
    pid = adb('shell', 'pidof', 'com.dianping.v1').split()[0]
    (OUT / 'live-events.jsonl').write_text('', encoding='utf-8')
    client = subprocess.Popen([str(ROOT / '.tooling/frida-env/Scripts/python.exe'), '-X', 'utf8', str(ROOT / 'test/manual/frida-mapi-client.py'), pid, str(OUT / 'live-events.jsonl')], stdout=subprocess.PIPE, stderr=subprocess.PIPE, encoding='utf-8', errors='replace', env={**os.environ, 'PYTHONUTF8': '1'}, creationflags=subprocess.CREATE_NO_WINDOW)
    time.sleep(6)
    adb('shell', 'uiautomator', 'dump', '/sdcard/codex-runtime-check.xml')
    nodes = list(ET.fromstring(adb('shell', 'cat', '/sdcard/codex-runtime-check.xml')).iter('node'))
    refresh = next((n for n in nodes if n.get('text') == '刷新'), None)
    if refresh is not None:
        a, b, c, d = map(int, re.findall(r'\d+', refresh.get('bounds')))
        adb('shell', 'input', 'tap', str((a + c) // 2), str((b + d) // 2))
    else:
        adb('shell', 'am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', uri)
    try:
        stdout, stderr = client.communicate(timeout=35)
    except subprocess.TimeoutExpired as error:
        stdout = error.stdout or ''
        stderr = error.stderr or ''
        if isinstance(stdout, bytes): stdout = stdout.decode('utf-8', errors='replace')
        if isinstance(stderr, bytes): stderr = stderr.decode('utf-8', errors='replace')
        client.kill()
        client.wait(timeout=8)
        STATE['clientTimedOut'] = True
    for line in stdout.splitlines():
        if 'CODEX_MAPI ' in line:
            try: STATE['events'].append(json.loads(line.split('CODEX_MAPI ', 1)[1]))
            except ValueError: pass
    STATE['clientExitCode'] = client.returncode
    if (OUT / 'live-events.jsonl').exists():
        STATE['events'] = [json.loads(line) for line in (OUT / 'live-events.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
    STATE['attachErrorCategories'] = [word for word in ('timed out', 'connection closed', 'unable to find process', 'ProcessNotFoundError', 'TransportError', 'Java is not defined', 'process terminated') if word in stdout + stderr]
    print(json.dumps({'events': STATE['events'], 'clientExitCode': client.returncode, 'attachErrorCategories': STATE['attachErrorCategories']}, ensure_ascii=False), flush=True)
finally:
    if client is not None and client.poll() is None:
        client.terminate()
        client.wait(timeout=8)
    if server_pid:
        try:
            command_line = adb('shell', 'cat', '/proc/' + server_pid + '/cmdline')
            if command_line.startswith(REMOTE): adb('shell', 'kill', server_pid)
            STATE['serverStopped'] = True
        except RuntimeError: STATE['serverStopped'] = True
    if forwarded:
        adb('forward', '--remove', 'tcp:' + PORT)
        STATE['forwardRemoved'] = True
    if enabled:
        manager('setting', '-v', INSTANCE, '-k', 'root_permission', '-val', previous['root_permission'])
        restart()
        STATE['rootRestored'] = json.loads(manager('setting', '-v', INSTANCE, '-k', 'root_permission'))['root_permission'] == previous['root_permission']
    (OUT / 'session.json').write_text(json.dumps(STATE, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'rootRestored': STATE['rootRestored'], 'forwardRemoved': STATE['forwardRemoved'], 'serverStopped': STATE['serverStopped']}, ensure_ascii=False), flush=True)

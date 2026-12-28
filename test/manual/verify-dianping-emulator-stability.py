"""Observe app startup and process continuity without logging in or clearing data."""
import argparse
import json
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--serial', required=True)
parser.add_argument('--label', required=True)
parser.add_argument('--seconds', type=int, default=60)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
adb = root / '.tooling/android-sdk/platform-tools/adb.exe'
out = root / 'test/reports/android-emulator-20261123/crash-repair'
out.mkdir(parents=True, exist_ok=True)

def shell(*items, timeout=20):
    result = subprocess.run([str(adb), '-s', args.serial, 'shell', shlex.join(items)], capture_output=True, encoding='utf-8', errors='replace', timeout=timeout)
    return result.stdout.strip()

baseline_crashes = shell('logcat', '-b', 'crash', '-d', '-t', '1000')
shell('am', 'force-stop', 'com.dianping.v1')
shell('am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-n', 'com.dianping.v1/.NovaMainActivity')
start = time.monotonic()
samples = []
while time.monotonic() - start < args.seconds:
    time.sleep(5)
    samples.append({'elapsedSeconds': round(time.monotonic() - start, 1), 'pids': shell('pidof', 'com.dianping.v1')})
    print(json.dumps(samples[-1]), flush=True)
shell('uiautomator', 'dump', '/sdcard/codex-stability.xml')
try:
    nodes = list(ET.fromstring(shell('cat', '/sdcard/codex-stability.xml')).iter('node'))
    ui = {'packages': sorted(set(n.get('package', '') for n in nodes)), 'knownLabels': [n.get('text') for n in nodes if n.get('text') in ['大众点评隐私政策协议', '同意', '不同意', '手机号登录/注册', '首页', '我的', '刷新', '网络异常']]}
except ET.ParseError:
    ui = {'unavailable': True}
after_crashes = shell('logcat', '-b', 'crash', '-d', '-t', '1000')
new_crash_lines = [s for s in after_crashes.splitlines() if s not in baseline_crashes and 'Fatal signal' in s and 'com.dianping.v1' in s]
result = {'serial': args.serial, 'samples': samples, 'distinctNonemptyPids': sorted(set(s['pids'] for s in samples if s['pids'])), 'newDianpingFatalSignals': new_crash_lines, 'ui': ui, 'dataCleared': False, 'loginSubmitted': False}
(out / (args.label + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=False), flush=True)

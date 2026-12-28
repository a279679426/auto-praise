"""复现真实评价页加载故障，只保留针对性脱敏日志。"""
import argparse
import json
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
parser = argparse.ArgumentParser()
parser.add_argument('--serial', default='127.0.0.1:16384')
parser.add_argument('--label', default='baseline')
parser.add_argument('--uri', default='dianping://ugcwrite?contenttype=1&refertype=0&referid=k1UqlGO6QTaq0r46&checkdraft=true&dotsource=200&ismodal=true')
args = parser.parse_args()
if not re.fullmatch(r'[a-zA-Z0-9_-]+', args.label):
    raise ValueError('无效记录名称')
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123/mumu-loader-fix' / args.label
OUT.mkdir(parents=True, exist_ok=True)

def adb(*parts):
    if parts[0] == 'shell':
        parts = ('shell', shlex.join(parts[1:]))
    result = subprocess.run([str(ADB), '-s', args.serial, *parts], capture_output=True, encoding='utf-8', errors='replace', timeout=30)
    dump_completed = parts[0] == 'shell' and 'uiautomator dump ' in parts[1] and 'UI hierchary dumped to:' in result.stdout
    if result.returncode and not dump_completed:
        raise RuntimeError((result.stderr or result.stdout)[:160])
    return result.stdout.strip()

start = adb('shell', 'date', '+%m-%d %H:%M:%S.000')
adb('shell', 'input', 'keyevent', '224')
adb('shell', 'am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', args.uri)
time.sleep(6)
for attempt in range(3):
    try:
        adb('shell', 'uiautomator', 'dump', '/sdcard/codex-loader-check.xml')
        break
    except RuntimeError:
        if attempt == 2:
            raise
        time.sleep(2)
nodes = list(ET.fromstring(adb('shell', 'cat', '/sdcard/codex-loader-check.xml')).iter('node'))
labels = [n.get('text') for n in nodes if n.get('text') in ('口味', '环境', '服务')]
text_input = any(n.get('class') == 'android.widget.EditText' and n.get('package') == 'com.dianping.v1' for n in nodes)
login_visible = any(n.get('text') in ('手机号登录/注册', '获取验证码', '密码登录', '请输入手机号') for n in nodes)
review_controls = any(n.get('text') in ('存草稿', '发布') for n in nodes)
editor = text_input and not login_visible and (review_controls or bool(labels))
passed = editor and set(labels) == {'口味', '环境', '服务'}
state = {'serial': args.serial, 'editorVisible': editor, 'textInputPresent': text_input, 'loginVisible': login_visible, 'ratingLabels': labels, 'passed': passed, 'errorLabels': [n.get('text') for n in nodes if n.get('text') in ('刷新', '网络信号不太好', '网络异常', '登录', '立即登录', '验证')], 'proxy': adb('shell', 'settings', 'get', 'global', 'http_proxy'), 'published': False}
pid = adb('shell', 'pidof', 'com.dianping.v1').split()[0]
logs = adb('logcat', '-d', '-b', 'all', '--pid=' + pid, '-T', start)
needles = ('contentmodules', 'fetchV2', 'checkuserforbidden', 'Exception', 'exception', 'TypeError', 'ReferenceError', 'SyntaxError', 'JS ERROR', 'QuickJS error', 'network error', 'NetworkError', 'SSLHandshake', 'ugc-addcontent-post')
entries = []
for line in logs.splitlines():
    if not any(t in line for t in needles):
        continue
    # 不保留请求正文、认证头或账号信息；仅保留日志类别、错误类型和常量接口线索。
    tag = re.match(r'\S+\s+\S+\s+\d+\s+\d+\s+([VDIWEF])\s+([^:]+):', line)
    item = {'level': tag.group(1) if tag else '', 'tag': tag.group(2).strip() if tag else '', 'markers': [n for n in needles if n in line]}
    item['errorTypes'] = sorted(set(re.findall(r'\b[A-Za-z_$][A-Za-z0-9_.$]*(?:Exception|Error)\b', line)))
    item['codes'] = re.findall(r'(?:errCode|errorCode|statusCode|responseCode)\s*[:=]\s*(-?\d+)', line)
    item['paths'] = sorted(set(re.findall(r'/mapi/[A-Za-z0-9_./-]+\.bin', line)))
    entries.append(item)
(OUT / 'result.json').write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
(OUT / 'targeted-log-summary.json').write_text(json.dumps(entries, ensure_ascii=False, indent=2), encoding='utf-8')
shot = subprocess.run([str(ADB), '-s', args.serial, 'exec-out', 'screencap', '-p'], capture_output=True, check=True, timeout=20).stdout
(OUT / 'screen.png').write_bytes(shot)
print(json.dumps({**state, 'targetedLogEntries': entries[-45:]}, ensure_ascii=False), flush=True)
raise SystemExit(0 if passed else 1)

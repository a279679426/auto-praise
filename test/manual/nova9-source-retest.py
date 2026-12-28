"""Source-informed controls on the authorized nova 9; never saves or publishes by tap."""
import io
import json
import re
import shlex
import subprocess
import time
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123/nova9-source-retest'
OUT.mkdir(parents=True, exist_ok=True)
SERIAL = '7SQ0221B23036546'

def shell(*args):
    r = subprocess.run([str(ADB), '-s', SERIAL, 'shell', shlex.join(args)], capture_output=True, encoding='utf-8', errors='replace', timeout=25)
    if r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout

def observe(label, marker):
    shell('uiautomator', 'dump', '/sdcard/codex-nova9-source.xml')
    nodes = list(ET.fromstring(shell('cat', '/sdcard/codex-nova9-source.xml')).iter('node'))
    shot = subprocess.run([str(ADB), '-s', SERIAL, 'exec-out', 'screencap', '-p'], capture_output=True, check=True, timeout=20).stdout
    im = Image.open(io.BytesIO(shot)).convert('RGB')
    counts = {}
    for name in ['口味', '环境', '服务']:
        node = next((n for n in nodes if n.get('text') == name), None)
        if node is None:
            counts[name] = None
            continue
        x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds')))
        y = (y1+y2)//2
        counts[name] = sum(1 for r, g, b in im.crop((225, y-40, 1005, y+40)).getdata() if r > 220 and 45 < g < 155 and b < 110)
    im.crop((0, 380, im.width, min(1450, im.height))).save(OUT / (label+'.png'))
    return {'case': label, 'packages': sorted(set(n.get('package', '') for n in nodes)), 'editorVisible': any(n.get('class') == 'android.widget.EditText' and n.get('package') == 'com.dianping.v1' for n in nodes), 'markerVisible': any(marker in n.get('text', '') for n in nodes), 'subratingOrangePixels': counts}

results = []
start_time = shell('date', '+%m-%d %H:%M:%S.000').strip()
for label, star, include_scores in [('overall30-before', 30, False), ('overall50-with-scores', 50, True), ('overall30-after', 30, False)]:
    marker = 'NOVA9-' + label
    data = {'valueType': 'ContentUserData', 'isPresent': True, 'content': marker+' 测试文案，请勿发布。'}
    if include_scores:
        data['scores'] = [{'name': n, 'value': v} for n, v in zip(['口味', '环境', '服务'], [30, 40, 50])]
    encoded = urllib.parse.quote(json.dumps(data, ensure_ascii=False, separators=(',', ':')), safe='')
    query = {'contenttype': 1, 'refertype': 0, 'referid': 'k1UqlGO6QTaq0r46', 'checkdraft': 'false', 'dotsource': 200, 'ismodal': 'true', 'star': star, 'userdata': encoded}
    shell('am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', 'dianping://ugcwrite?'+urllib.parse.urlencode(query))
    time.sleep(4)
    row = observe(label, marker)
    for _ in range(2):
        if row['editorVisible'] and row['markerVisible']:
            break
        time.sleep(2)
        row = observe(label, marker)
    row.update(requestedOverallStar=star, scoresInUserdata=include_scores, actualScoreNamesVerified=False, saveClicked=False, published=False)
    results.append(row)
    (OUT/'results.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(row, ensure_ascii=False), flush=True)
    if not row['editorVisible'] or not row['markerVisible']:
        raise RuntimeError('Editor/text control failed; stop rather than interpreting a missing score.')
r = subprocess.run([str(ADB), '-s', SERIAL, 'logcat', '-d', '-T', start_time], capture_output=True, encoding='utf-8', errors='replace', timeout=20)
observations = []
for line in r.stdout.splitlines():
    if 'codecache' in line and 'ugc-addcontent-post/index-bundle.js' in line:
        match = re.search(r'buffer size:\s*(\d+)', line)
        observations.append({'resource': 'ugc-addcontent-post/index-bundle.js', 'bufferBytes': int(match[1]) if match else None})
(OUT/'runtime-resource-observations.json').write_text(json.dumps(observations, indent=2), encoding='utf-8')
print(json.dumps({'runtimeResourceObservations': observations, 'runtimeVersionVerified': False}), flush=True)

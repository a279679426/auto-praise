"""Connected-device draft envelope probe. Only a load-error refresh may be tapped."""
import argparse, io, json, re, shlex, subprocess, time, urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123'
SERIAL = '7SQ0221B23036546'
SHOP = 'k1UqlGO6QTaq0r46'

def shell(*args):
    result = subprocess.run([str(ADB), '-s', SERIAL, 'shell', shlex.join(args)], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=30)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout

def encode(obj):
    return urllib.parse.quote(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), safe='')

def capture(name, marker):
    shell('uiautomator', 'dump', '/sdcard/window-nfc.xml')
    tree = ET.fromstring(shell('cat', '/sdcard/window-nfc.xml'))
    nodes = list(tree.iter('node'))
    shot = subprocess.run([str(ADB), '-s', SERIAL, 'exec-out', 'screencap', '-p'], capture_output=True, check=True, timeout=30).stdout
    image = Image.open(io.BytesIO(shot)).convert('RGB')
    counts = {}
    for label in ['口味', '环境', '服务']:
        node = next((n for n in nodes if n.get('text') == label), None)
        if node is None:
            counts[label] = None
            continue
        a, b, c, d = map(int, re.findall(r'\d+', node.get('bounds')))
        y = (b + d) // 2
        counts[label] = sum(1 for r, g, b in image.crop((225, y-40, 1005, y+40)).getdata() if r > 220 and 45 < g < 155 and b < 110)
    image.crop((0, 380, image.width, 1450)).save(OUT / f'scored-model-{name}.png')
    return {'case': name, 'editorAvailable': any(n.get('class') == 'android.widget.EditText' and n.get('package') == 'com.dianping.v1' for n in nodes), 'markerVisible': any(marker in n.get('text', '') for n in nodes), 'subratingOrangePixels': counts, 'savedByTap': False, 'published': False}

parser = argparse.ArgumentParser()
parser.add_argument('--sdk-candidates', action='store_true')
parser.add_argument('--sdk-minimal', action='store_true')
args = parser.parse_args()
if args.sdk_minimal:
    args.sdk_candidates = True
results = []
cases = ['baseline', 'sdk-title-score', 'sdk-name-dishes', 'sdk-title-accurate', 'baseline-after'] if args.sdk_candidates else ['baseline', 'userdata-modules', 'query-wrapped-model', 'userdata-envelope']
for case in cases:
    marker = 'MODEL-CHECK-' + case
    text = {'valueType': 'ContentUserData', 'isPresent': True, 'content': marker + ' 测试文案，请勿发布。'}
    score = {'valueType': 'UGCScoreUserData', 'isPresent': True, 'star': 50, 'scores': [{'isPresent': True, 'name': n, 'value': v} for n, v in zip(['口味', '环境', '服务'], [30, 40, 50])]}
    if case in ['sdk-title-score', 'sdk-title-accurate']:
        score['scores'] = [{'title': n, 'score': v, **({'accurateScore': v} if case == 'sdk-title-accurate' else {})} for n, v in zip(['菜品', '环境', '服务'], [30, 40, 50])]
    elif case == 'sdk-name-dishes':
        score['scores'] = [{'isPresent': True, 'name': n, 'value': v} for n, v in zip(['菜品', '环境', '服务'], [30, 40, 50])]
    model = {'contentType': 1, 'referId': SHOP, 'referType': 0, 'modulesData': [{'moduleKey': 'ugc_content_module', 'data': text}, {'moduleKey': 'ugc_score_module', 'data': score}]}
    envelope = {'wrappedModel': model, 'baseInfo': {'shopUuid': SHOP, 'isAutoSaved': True}}
    query = {'contenttype': 1, 'refertype': 0, 'referid': SHOP, 'checkdraft': 'false', 'dotsource': 200, 'ismodal': 'true', 'star': 50}
    payload = text.copy()
    if case.startswith('sdk-'):
        payload.update({'scores': score['scores'], 'scoreDetails': score['scores'], 'UGCScoreUserData': score, 'modulesData': model['modulesData']})
        query['scores'] = encode(score['scores'])
        query['scoreDetails'] = encode(score['scores'])
        query['scorelist'] = encode(score['scores'])
    if case == 'userdata-modules':
        payload['modulesData'] = model['modulesData']
    elif case == 'query-wrapped-model':
        query['wrappedModel'] = encode(model)
        query['baseInfo'] = encode(envelope['baseInfo'])
    elif case == 'userdata-envelope':
        payload.update(envelope)
    elif case.startswith('sdk-'):
        payload['modulesData'] = model['modulesData']
        payload['scores'] = score['scores']
    if args.sdk_minimal and case.startswith('sdk-'):
        payload = {**text, 'scores': score['scores']}
        for key in ['scores', 'scoreDetails', 'scorelist']:
            query.pop(key, None)
    query['userdata'] = encode(payload)
    shell('am', 'start', '-W', '-f', '0x18000000', '-a', 'android.intent.action.VIEW', '-d', 'dianping://ugcwrite?' + urllib.parse.urlencode(query))
    time.sleep(4)
    result = capture(case, marker)
    for retry in range(3):
        if result['editorAvailable'] and result['markerVisible']:
            break
        if retry == 0:
            tree = ET.fromstring(shell('cat', '/sdcard/window-nfc.xml'))
            refresh = next((n for n in tree.iter('node') if n.get('text') == '刷新' and n.get('package') == 'com.dianping.v1'), None)
            if refresh is not None:
                a, b, c, d = map(int, re.findall(r'\d+', refresh.get('bounds')))
                shell('input', 'tap', str((a+c)//2), str((b+d)//2))
        time.sleep(2)
        result = capture(case, marker)
    results.append(result)
    report_name = 'bee-api-score-candidates-probe.json' if args.sdk_candidates else 'scored-draft-envelope-probe.json'
    if args.sdk_minimal:
        report_name = 'bee-api-score-minimal-probe.json'
    result['scoreCandidate'] = score if case.startswith('sdk-') else None
    (OUT / report_name).write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False), flush=True)
    if (not result['editorAvailable'] or not result['markerVisible']) and not args.sdk_candidates:
        raise RuntimeError('Editor or content control failed; do not interpret ratings.')
    if case == 'baseline' and (not result['editorAvailable'] or not result['markerVisible']):
        raise RuntimeError('Baseline failed; stop the candidate batch.')

"""Open test links and record editor contents. Never taps save/publish.

Usage: ADB=/path/to/adb python3 test/manual/probe-meituan-prefill.py CASE
"""
import argparse
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import time
import urllib.parse
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('case')
parser.add_argument('--shop', default='1772363789')
parser.add_argument('--text', help='Override marker, e.g. an ASCII-only control')
parser.add_argument('--params-json', type=Path, help='JSON object with query overrides')
parser.add_argument('--output', default='meituan-prefill-20261125')
parser.add_argument('--intent-text', action='store_true', help='Diagnostic: send unencoded Intent string extras')
parser.add_argument('--replace-params', action='store_true', help='Use only --params-json, without baseline query parameters')
parser.add_argument('--path', choices=['/mrn', '/addreview'], default='/mrn', help='Native route under test')
args = parser.parse_args()
adb = os.environ.get('ADB') or shutil.which('adb')
if not adb:
    raise SystemExit('Set ADB or add adb to PATH')
out = Path(__file__).resolve().parents[1] / 'reports' / args.output
out.mkdir(parents=True, exist_ok=True)

def shell(*argv):
    return subprocess.check_output([adb, 'shell', shlex.join(argv)], text=True, timeout=30)

marker = args.text or 'MT-' + args.case + ' 测试文案，请勿发布。中文换行\n第二行 & + # 🍲'
payload = json.dumps(dict(valueType='ContentUserData', isPresent=True, content=marker), ensure_ascii=False, separators=(',', ':'))
fields = ['content', 'text', 'reviewContent', 'reviewText', 'comment', 'commentContent', 'commentText', 'defaultContent']
params = dict(referType='164', mrn_entry='review-edit-page', source='101', entryId=args.shop,
              isOreo='true', mrn_biz='group', referId=args.shop, referid=args.shop,
              refertype='164', shopId=args.shop, bu_type='food', mrn_component='review-edit-page', star='50')
if args.case == 'all-direct':
    params.update(dict.fromkeys(fields, marker))
elif args.case in fields:
    params[args.case] = marker
elif args.case == 'content-double':
    params['content'] = urllib.parse.quote(marker, safe='')
elif args.case in ['userdata-single', 'userdata-double']:
    params['userdata'] = payload if args.case.endswith('single') else urllib.parse.quote(payload, safe='')
elif args.case not in ['baseline', 'dianping-control'] and not args.params_json and not args.intent_text:
    raise SystemExit('Unknown case')
if args.params_json:
    extra = json.loads(args.params_json.read_text())
    if not isinstance(extra, dict) or not all(isinstance(v, (str, int, bool)) for v in extra.values()):
        raise SystemExit('Query overrides must be a JSON object with scalar values')
    if args.replace_params:
        params = extra
    else:
        params.update(extra)
url = 'imeituan://www.meituan.com' + args.path + '?' + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
package = 'com.sankuai.meituan'
if args.case == 'dianping-control':
    package = 'com.dianping.v1'
    params = dict(contenttype='1', refertype='0', referid='k1UqlGO6QTaq0r46',
                  checkdraft='false', dotsource='200', ismodal='true', star='50',
                  userdata=urllib.parse.quote(payload, safe=''))
    url = 'dianping://ugcwrite?' + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
shell('am', 'force-stop', package)
launch = ['am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', url]
if args.intent_text:
    for key in [*fields, 'body', 'reviewBody', 'review_content', 'comment_content']:
        launch += ['--es', key, marker]
shell(*launch)
time.sleep(4)
shell('uiautomator', 'dump', '/sdcard/codex-meituan-probe.xml')
xml = shell('cat', '/sdcard/codex-meituan-probe.xml')
nodes = list(ET.fromstring(xml).iter('node'))
edits = [n.get('text', '') for n in nodes if n.get('class') == 'android.widget.EditText']
result = dict(case=args.case, url=url, expected=marker, edits=edits,
              unencodedIntentExtras=args.intent_text,
              exactMatch=marker in edits, markerVisible=any(marker in n.get('text', '') for n in nodes),
              labels=[n.get('text') for n in nodes if n.get('text') and n.get('class') != 'android.widget.EditText'],
              saveClicked=False, published=False)
(out / (args.case + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
(out / (args.case + '.xml')).write_text(xml)
(out / (args.case + '.png')).write_bytes(subprocess.check_output([adb, 'exec-out', 'screencap', '-p'], timeout=20))
print(json.dumps({k: result[k] for k in ['case', 'edits', 'exactMatch', 'markerVisible']}, ensure_ascii=False))

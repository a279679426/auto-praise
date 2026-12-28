"""Stage E helpers, restricted to our connected writer package."""
import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import xml.etree.ElementTree as ET

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parent.parent
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
PACKAGE = 'com.autopraise.nfcwriter.validation'
REPORT = ROOT / 'test/reports/android-stage-e'
REPORT.mkdir(parents=True, exist_ok=True)

def adb(*args, check=True):
    return subprocess.run([str(ADB), '-s', '7SQ0221B23036546', *args], check=check, capture_output=True)

def ui():
    adb('shell', 'uiautomator', 'dump', '/sdcard/nfc-e.xml')
    adb('pull', '/sdcard/nfc-e.xml', str(REPORT / 'ui.xml'))
    return list(ET.parse(REPORT / 'ui.xml').iter('node'))

action = sys.argv[1]
if action == 'ui':
    print(json.dumps([{'text': n.get('text'), 'bounds': n.get('bounds'), 'enabled': n.get('enabled')} for n in ui() if n.get('text')], ensure_ascii=False))
elif action == 'tap':
    import re
    nodes = [n for n in ui() if n.get('text') == sys.argv[2]]
    if len(nodes) != 1: raise RuntimeError('Expected one visible matching control')
    x1,y1,x2,y2 = map(int, re.findall(r'\d+', nodes[0].get('bounds')))
    adb('shell', 'input', 'tap', str((x1+x2)//2), str((y1+y2)//2))
elif action == 'launch':
    adb('shell', 'am', 'start', '-n', PACKAGE+'/com.autopraise.nfcwriter.MainActivity')
elif action == 'stop':
    adb('shell', 'am', 'force-stop', PACKAGE)
elif action == 'db':
    for suffix in ['', '-wal', '-shm']:
        result = adb('exec-out', 'run-as', PACKAGE, 'cat', 'databases/nfc-writer.db'+suffix, check=False)
        if result.returncode == 0: (REPORT / ('nfc-writer.db'+suffix)).write_bytes(result.stdout)
    db = sqlite3.connect(REPORT / 'nfc-writer.db')
    db.row_factory = sqlite3.Row
    original = [dict(row) for row in db.execute('SELECT * FROM local_operations WHERE id NOT IN (SELECT id FROM remote_attempts) ORDER BY id')]
    output = {'originalCount': len(original), 'originalHash': hashlib.sha256(json.dumps(original, sort_keys=True).encode()).hexdigest(),
              'attempts': [dict(row) for row in db.execute('SELECT id,sequence,writingIntent,result,removed,reconciled FROM remote_attempts')],
              'outbox': [dict(row) for row in db.execute('SELECT eventId,attemptId,sequence FROM result_outbox ORDER BY sequence')],
              'operations': [dict(row) for row in db.execute('SELECT id,outcome,code FROM local_operations ORDER BY recordedAt DESC LIMIT 6')]}
    print(json.dumps(output, ensure_ascii=False))
elif action == 'screen':
    adb('shell', 'screencap', '-p', '/sdcard/nfc-e.png')
    adb('pull', '/sdcard/nfc-e.png', str(REPORT/'screen.png'))
else: raise RuntimeError('Unknown action')

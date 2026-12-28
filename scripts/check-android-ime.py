"""Check the actual IME inset while this app's URL field is focused."""
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
SERIAL = '7SQ0221B23036546'
def adb(*args):
    return subprocess.check_output([str(ADB), '-s', SERIAL, *args], encoding='utf-8', errors='replace')

ime = adb('shell', 'dumpsys', 'input_method')
windows = adb('shell', 'dumpsys', 'window', 'windows')
served = re.findall(r'^\s+mServedView=([^\n]+)', ime, re.M)
assert re.search(r'imeInputTarget[^\n]+com.autopraise.nfcwriter.validation', windows), 'Focus must belong to NFC app'
block = re.search(r'Window #\d+ Window\{[^\n]+ InputMethod\}:([\s\S]+?)(?=\n  Window #|\Z)', windows)
assert block, 'No IME window'
frame = re.search(r'mFrame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]', block[1])
inset = re.search(r'mGivenContentInsets=\[\d+,(\d+)\]', block[1])
assert frame and inset, 'IME geometry unavailable'
height = int(frame[4]) - int(frame[2]) - int(inset[1])
report = {'keyboardHeightPx': height, 'inputShown': 'mInputShown=true' in ime,
          'servedView': served[-1].split('{')[0] if served else None,
          'status': 'PASS' if height >= 300 and 'mInputShown=true' in ime else 'FAIL'}
out = ROOT / 'test/reports/android-stage-c'; out.mkdir(parents=True, exist_ok=True)
name = sys.argv[1] if len(sys.argv) > 1 else 'ime'
assert re.fullmatch(r'[a-zA-Z0-9_-]+', name)
(out / (name + '.json')).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
sys.exit(0 if report['status'] == 'PASS' else 1)

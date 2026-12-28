"""在已授权的临时模拟器读取草稿/模块缓存，最后恢复 root 设置。"""
import json
import re
import shlex
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / '.tooling/android-sdk/platform-tools/adb.exe'
MANAGER = 'C:/Program Files/Netease/MuMu/nx_main/MuMuManager.exe'
OUT = ROOT / 'test/reports/dianping-ugcwrite-20261123/usb-mumu-joint'
OUT.mkdir(parents=True, exist_ok=True)
SERIAL = '127.0.0.1:16384'
STATE = {'rootEnabledForInspection': False, 'rootRestored': False, 'systemDiskSettingChanged': False, 'proxyChanged': False, 'rawPrivateFilesSaved': False, 'published': False}

def run(args, timeout=30):
    result = subprocess.run(args, capture_output=True, encoding='utf-8', errors='replace', timeout=timeout)
    if result.returncode:
        raise RuntimeError('命令失败：' + str(args[0]) + ' ' + result.stderr.strip()[:160] + ' ' + result.stdout.strip()[:160])
    return result.stdout.strip()

def shell(*args):
    return run([str(ADB), '-s', SERIAL, 'shell', shlex.join(args)])

def manage(*args):
    return run([MANAGER, *args], 45)

def restart_and_wait():
    try:
        previous_boot = shell('cat', '/proc/sys/kernel/random/boot_id')
    except RuntimeError:
        previous_boot = None
    manage('control', '-v', '0', 'restart')
    for _ in range(120):
        try:
            run([str(ADB), 'connect', SERIAL], 5)
            current_boot = shell('cat', '/proc/sys/kernel/random/boot_id')
            if current_boot != previous_boot and shell('getprop', 'sys.boot_completed') == '1':
                return
        except (RuntimeError, subprocess.TimeoutExpired):
            pass
        time.sleep(1)
    raise RuntimeError('模拟器未完成启动。')

try:
    # 仅打开私有文件读取所需的 root；系统盘继续保持只读。
    manage('setting', '-v', '0', '-k', 'root_permission', '-val', 'true')
    STATE['rootEnabledForInspection'] = True
    restart_and_wait()
    run([str(ADB), '-s', SERIAL, 'root'])
    time.sleep(3)
    run([str(ADB), 'connect', SERIAL])
    STATE['rootIdentityVerified'] = 'uid=0' in shell('id')
    if not STATE['rootIdentityVerified']:
        raise RuntimeError('模拟器 root 不可用。')
    base = '/data/user/0/com.dianping.v1'
    # 仅列出草稿相关名称和模块缓存目录，不导出数据库或账号配置。
    files = shell('sh', '-c', 'find ' + base + '/files ' + base + '/cache -maxdepth 4 -type f 2>/dev/null').splitlines()
    drafts = [p for p in files if re.search(r'(ugc.?draft|review.?draft|draft)', p, re.I)]
    module_caches = [p for p in files if re.search(r'(review_content|picasso.*storage|shared.*storage|mmkv)', p, re.I)]
    STATE['draftPaths'] = drafts[:100]
    STATE['candidateCachePaths'] = module_caches[:100]
    # 查看顶层目录以定位草稿存储分支；不读取其中的账号数据。
    STATE['topLevelDirectories'] = shell('sh', '-c', 'find ' + base + '/files -maxdepth 2 -type d 2>/dev/null').splitlines()[:180]
    score_names = []
    # 针对候选草稿文件，只回传评分键旁的短片段，不落盘整个文件。
    for path in drafts[:40]:
        pattern = r'"scoreName"[[:space:]]*:[[:space:]]*"[^"\n]{1,80}"'
        command = 'grep -aEo ' + shlex.quote(pattern) + ' ' + shlex.quote(path) + ' 2>/dev/null || true'
        for match in shell('sh', '-c', command).splitlines():
            try:
                value = json.loads('{' + match + '}')['scoreName']
                score_names.append({'source': path, 'scoreName': value})
            except (ValueError, KeyError):
                pass
    STATE['scoreNames'] = score_names
    selected = [p for p in drafts + module_caches if p.endswith('/kv') and ('ugc_draft' in p or 'review_content' in p)]
    STATE['targetedStorageScan'] = []
    for path in selected:
        result = subprocess.run([str(ADB), '-s', SERIAL, 'exec-out', 'cat', path], capture_output=True, timeout=25)
        data = result.stdout
        item = {'source': path, 'bytes': len(data), 'scorePairs': [], 'moduleMarkers': {}}
        if len(data) > 8_000_000:
            item['skippedOversize'] = True
            STATE['targetedStorageScan'].append(item)
            continue
        text = data.decode('utf-8', errors='ignore')
        for marker in ('UGCScoreUserData', 'ugc_score_module', 'scoreName', 'scores', 'k1UqlGO6QTaq0r46'):
            item['moduleMarkers'][marker] = text.count(marker)
        # MMKV 包装可能包含 JSON 或转义 JSON；只保留评分键值。
        seen = set()
        def score_pairs(value, in_score=False):
            if isinstance(value, dict):
                active = in_score or value.get('valueType') == 'UGCScoreUserData' or value.get('sectionClass') == 'ugc_score_module'
                if active:
                    name = value.get('scoreName', value.get('name'))
                    number = value.get('value')
                    if isinstance(name, str) and len(name) <= 80 and isinstance(number, (int, float)) and not isinstance(number, bool):
                        pair = (name, number)
                        if pair not in seen:
                            seen.add(pair)
                            item['scorePairs'].append({'name': name, 'value': number})
                for key, child in value.items():
                    if isinstance(child, (dict, list)):
                        score_pairs(child, active or key in ('scores', 'score'))
            elif isinstance(value, list):
                for child in value:
                    score_pairs(child, in_score)
        decoder = json.JSONDecoder()
        for candidate in (text, text.replace('\\"', '"')):
            for match in list(re.finditer(r'\{', candidate))[:1500]:
                try:
                    obj, end = decoder.raw_decode(candidate, match.start())
                    score_pairs(obj)
                except (ValueError, RecursionError):
                    pass
        STATE['targetedStorageScan'].append(item)
finally:
    if STATE['rootEnabledForInspection']:
        manage('setting', '-v', '0', '-k', 'root_permission', '-val', 'false')
        restart_and_wait()
        STATE['rootRestored'] = 'uid=2000' in shell('id')
    (OUT / 'mumu-private-draft-inspection.json').write_text(json.dumps(STATE, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(STATE, ensure_ascii=False), flush=True)

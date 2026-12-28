"""mitmproxy addon: retain metadata and score structures, never headers or raw flows."""
import hashlib
import json
import os
import gzip
import zlib
from pathlib import Path

OUT = Path(os.environ.get('MITM_SCORE_OUT', str(Path(__file__).resolve().parents[1] / 'reports/mitmproxy-dianping-20261123')))
OUT.mkdir(parents=True, exist_ok=True)
STATE = {'requests': [], 'responses': [], 'tlsErrors': [], 'tlsEstablished': [], 'connects': [], 'scoreObjects': [], 'scripts': [], 'editorConfigEntries': [], 'scoreAnalytics': [], 'analyticsBodies': []}
SUFFIXES = ('dianping.com', 'meituan.com', 'dpfile.com', 'sankuai.com', 'meituan.net')

def allowed(host):
    return any(host == suffix or host.endswith('.' + suffix) for suffix in SUFFIXES) or host == 'mitm.it'

def path_of(flow):
    return flow.request.path.split('?', 1)[0].split('#', 1)[0][:240]

def persist():
    (OUT / 'capture-summary.json').write_text(json.dumps(STATE, ensure_ascii=False, indent=2), encoding='utf-8')

def request(flow):
    if allowed(flow.request.pretty_host):
        STATE['requests'].append({'host': flow.request.pretty_host, 'path': path_of(flow), 'method': flow.request.method, 'scheme': flow.request.scheme})
        if flow.request.pretty_host.startswith('lx') and flow.request.pretty_host.endswith('.meituan.com'):
            body = flow.request.content or b''
            candidates = [body]
            for decoder in (gzip.decompress, zlib.decompress):
                try:
                    candidates.append(decoder(body))
                except (OSError, EOFError, zlib.error):
                    pass
            parsed = False
            for candidate in candidates:
                try:
                    obj = json.loads(candidate)
                except (ValueError, UnicodeDecodeError):
                    continue
                parsed = True
                def walk_event(value):
                    if isinstance(value, dict):
                        events = [v for k, v in value.items() if k in ('bid', 'event_id', 'eventId') and isinstance(v, str) and v in ('b_dianping_nova_star_mv', 'b_dianping_nova_star_mc', 'b_dianping_nova_switch_star_mc')]
                        if events:
                            lab = value.get('val_lab', {})
                            if isinstance(lab, str):
                                try:
                                    lab = json.loads(lab)
                                except ValueError:
                                    lab = {}
                            title = lab.get('title') if isinstance(lab, dict) else None
                            if isinstance(title, str) and len(title) <= 80:
                                STATE['scoreAnalytics'].append({'event': events[0], 'title': title})
                        for child in value.values():
                            if isinstance(child, (dict, list)):
                                walk_event(child)
                    elif isinstance(value, list):
                        for child in value:
                            walk_event(child)
                walk_event(obj)
                break
            STATE['analyticsBodies'].append({'bytes': len(body), 'jsonParsed': parsed})
        persist()

def score_objects(obj, path='$', depth=0):
    if depth > 25:
        return
    if isinstance(obj, dict):
        names = {k: obj[k] for k in ('name', 'title', 'ScoreName', 'scoreName') if isinstance(obj.get(k), str) and len(obj[k]) <= 80}
        values = {k: obj[k] for k in ('value', 'score', 'accurateScore', 'ScoreType') if k in obj and isinstance(obj[k], (int, float, bool))}
        if names and values and ('score' in path.lower() or any(k != 'value' for k in values)):
            STATE['scoreObjects'].append({'jsonPath': path, **names, **values})
        for key, value in obj.items():
            if isinstance(value, (dict, list)):
                score_objects(value, path + '.' + str(key), depth + 1)
    elif isinstance(obj, list):
        for i, value in enumerate(obj[:500]):
            score_objects(value, path + '[' + str(i) + ']', depth + 1)

def response(flow):
    host = flow.request.pretty_host
    if not allowed(host):
        return
    body = flow.response.content or b''
    path = path_of(flow)
    meta = {'host': host, 'path': path, 'status': flow.response.status_code, 'contentType': flow.response.headers.get('content-type', ''), 'bytes': len(body)}
    if any(term in path.lower() for term in ('login', 'passport', 'sms', 'verify', 'risk', 'auth')) and body.lstrip().startswith((b'{', b'[')) and len(body) < 1_000_000:
        try:
            obj = json.loads(body)
            if isinstance(obj, dict):
                # Retain only numeric result codes and generic known error phrases.
                meta['resultCodes'] = {k: obj[k] for k in ('code', 'status', 'errorCode', 'errorcode') if isinstance(obj.get(k), (int, bool))}
                phrases = ('网络异常', '网络错误', '操作频繁', '验证失败', '系统繁忙', '稍后重试', '安全验证', '设备异常', '访问受限')
                meta['knownErrorPhrases'] = [s for s in phrases if s in body.decode('utf-8', 'replace')]
        except (ValueError, UnicodeDecodeError):
            pass
    relevant = any(term in path.lower() for term in ('ugc', 'review', 'picasso', 'draft', 'score'))
    if path == '/config/picassovc/checkList':
        try:
            config = json.loads(body)
            def walk_config(obj):
                if isinstance(obj, dict):
                    if any(isinstance(v, str) and 'ugc-addcontent-post' in v for v in obj.values()):
                        STATE['editorConfigEntries'].append({k: (v.split('?', 1)[0][:500] if isinstance(v, str) else v) for k, v in obj.items() if isinstance(v, (str, int, float, bool))})
                    for v in obj.values():
                        if isinstance(v, (dict, list)):
                            walk_config(v)
                elif isinstance(obj, list):
                    for v in obj:
                        walk_config(v)
            walk_config(config)
        except (ValueError, UnicodeDecodeError):
            pass
    if relevant:
        meta.update(sha256=hashlib.sha256(body).hexdigest(), prefixHex=body[:12].hex())
        if body.lstrip().startswith((b'{', b'[')) and len(body) < 10_000_000:
            try:
                score_objects(json.loads(body))
            except (ValueError, UnicodeDecodeError):
                meta['jsonParsed'] = False
    STATE['responses'].append(meta)
    cdn_script = any(s in host for s in ('meituan.net', 'dpfile.com')) and ('.js' in path or 'javascript' in meta['contentType'])
    target_symbols = b'UGCScoreUserData' in body or b'ugc_score_module' in body or b'ugc-addcontent-post' in body
    if ('ugc-addcontent-post' in path and '.js' in path) or (cdn_script and target_symbols):
        digest = hashlib.sha256(body).hexdigest()
        filename = 'ugc-addcontent-post-' + digest[:16] + '.js'
        (OUT / filename).write_bytes(body)
        STATE['scripts'].append({'file': filename, 'sha256': digest, 'bytes': len(body)})
    persist()

def tls_failed_client(data):
    host = data.context.client.sni or (data.context.server.address[0] if data.context.server.address else '')
    if allowed(host):
        STATE['tlsErrors'].append({'host': host, 'error': str(data.conn.error)[:400]})
        persist()

def tls_established_client(data):
    host = data.context.client.sni or (data.context.server.address[0] if data.context.server.address else '')
    if allowed(host):
        STATE['tlsEstablished'].append({'host': host})
        persist()

def http_connect(flow):
    if allowed(flow.request.host):
        STATE['connects'].append({'host': flow.request.host, 'port': flow.request.port})
        persist()

def error(flow):
    if flow.request and allowed(flow.request.pretty_host):
        STATE['responses'].append({'host': flow.request.pretty_host, 'path': path_of(flow), 'error': str(flow.error)[:400]})
        persist()

def done():
    persist()

persist()

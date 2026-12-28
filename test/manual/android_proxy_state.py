"""ADB 代理恢复：同时清空网络服务运行态，避免仅删数据库项后残留代理。"""
import time
KEYS = ('http_proxy', 'global_http_proxy_host', 'global_http_proxy_port', 'global_http_proxy_exclusion_list', 'global_proxy_pac_url')

def capture(adb):
    return {key: adb('shell', 'settings', 'get', 'global', key) for key in KEYS}

def restore(adb, previous):
    if previous['http_proxy'] in ('null', '', ':0') and previous['global_http_proxy_host'] in ('null', ''):
        # 删除 http_proxy 不一定触发网络服务清空；显式空代理先通知服务。
        adb('shell', 'settings', 'put', 'global', 'http_proxy', ':0')
        time.sleep(0.5)
    for key in KEYS:
        value = previous[key]
        if value == 'null':
            adb('shell', 'settings', 'delete', 'global', key)
        else:
            adb('shell', 'settings', 'put', 'global', key, value)
    return capture(adb) == previous

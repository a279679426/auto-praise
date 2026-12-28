import json
import os
import socket
import subprocess
import time
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, unquote, urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

TEXT = '双人套餐有两碗牛肉面，还配了两杯柠檬茶。'
WEB = 'https://links.example.org/review'
APP = 'imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=123'
DIANPING_APP = 'dianping://picassobox?contenttype=1&refertype=0&referid=shop123&picassoid=ugc-addcontent-post%2Findex-bundle.js'
VIEWPORTS = [(360, 800), (390, 844), (1440, 900)]
OUT = Path('test/reports/public-review-handoff')


def verify(base):
    OUT.mkdir(parents=True, exist_ok=True)
    report = {'scope': 'Edge 浏览器及受控 API 响应', 'passed': [], 'viewports': []}
    state = {'generation': 0, 'navigation_count': 0, 'active': True}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        )
        context = browser.new_context(permissions=['clipboard-read', 'clipboard-write'])
        context.set_default_timeout(6000)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        context.route('**/api/public/entries/ui-review', lambda route: route.fulfill(json={
            'storeName': '验收门店', 'status': 'ready' if state['active'] else 'setup_required',
            'platforms': [
                {'platform': 'meituan', 'label': '美团', 'url': APP},
                {'platform': 'dianping', 'label': '大众点评', 'url': WEB},
            ],
        }))

        def generate(route):
            state['generation'] += 1
            if state['generation'] == 1:
                route.fulfill(status=503, json={'message': '生成暂不可用'})
            else:
                route.fulfill(json={'id': 'fixture', 'status': 'succeeded', 'result': TEXT})

        def open_web(route):
            state['navigation_count'] += 1
            route.fulfill(body='模拟评价编辑页')

        context.route('**/api/public/entries/ui-review/generations', generate)
        context.route(WEB, open_web)
        page.goto(base + '/t/ui-review')
        expect(page.get_by_role('radio')).to_have_count(2)
        expect(page.get_by_role('button')).to_have_count(0)
        assert state['generation'] == 0
        page.get_by_text('大众点评', exact=True).click()
        expect(page.get_by_role('alert')).to_be_visible()
        page.get_by_role('button', name='重新准备文案').click()
        action = page.get_by_role('button', name='打开大众点评评价页')
        expect(action).to_be_enabled()
        expect(page.get_by_role('button')).to_have_count(1)
        expect(page.get_by_role('textbox')).to_have_count(0)
        expect(page.get_by_text(TEXT, exact=True)).to_have_count(0)
        report['passed'].append('选择平台才发起生成，失败可重试，正文不出现在页面')

        for width, height in VIEWPORTS:
            page.set_viewport_size({'width': width, 'height': height})
            box = action.bounding_box()
            assert box and box['width'] <= width and box['height'] >= 46 and box['y'] + box['height'] <= height
            assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
            page.screenshot(path=OUT / f'公开评价页-{width}.png')
            report['viewports'].append({'width': width, 'height': height, 'button': box})

        with context.expect_page() as opened:
            action.click()
        opened.value.wait_for_url(WEB)
        opened.value.close()
        expect(page.get_by_role('status')).to_contain_text('文案已复制')
        assert page.evaluate('navigator.clipboard.readText()') == TEXT
        assert state['navigation_count'] == 1
        report['passed'].append('一次点击写入真实浏览器剪贴板并打开 HTTPS 目标')

        page.get_by_text('美团', exact=True).click()
        app_action = page.get_by_role('button', name='打开美团评价页')
        expect(app_action).to_be_enabled()
        page.evaluate("navigator.clipboard.writeText('等待复制')")
        with page.expect_console_message(predicate=lambda message: 'imeituan://' in message.text):
            app_action.click()
        assert page.evaluate('navigator.clipboard.readText()') == TEXT
        assert len(context.pages) == 1 and state['generation'] == 2
        report['passed'].append('切换平台复用文案，复制后浏览器尝试唤起自定义协议')

        page.get_by_text('大众点评', exact=True).click()
        page.evaluate("() => { navigator.clipboard.writeText = async () => { throw new Error('denied') }; }")
        action.click()
        expect(page.get_by_role('status')).to_contain_text('复制失败')
        assert len(context.pages) == 1 and state['navigation_count'] == 1
        report['passed'].append('剪贴板拒绝时可重试，不导航且不残留标签页')

        state['active'] = False
        page.reload()
        page.get_by_text('美团', exact=True).click()
        expect(page.get_by_role('link', name='打开美团评价页')).to_have_attribute('href', APP)
        assert state['generation'] == 2 and not errors
        report['passed'].append('未启用文案时保留平台直达')
        verify_android(browser, base, report)
        browser.close()
    (OUT / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))


def verify_android(browser, base, report):
    context = browser.new_context(
        user_agent='Mozilla/5.0 (Linux; Android 12) Mobile Safari/537.36',
        viewport={'width': 390, 'height': 844},
        permissions=['clipboard-read', 'clipboard-write'],
    )
    context.set_default_timeout(6000)
    context.route('**/api/public/entries/ui-android', lambda route: route.fulfill(json={
        'storeName': '验收门店', 'status': 'ready',
        'platforms': [
            {'platform': 'meituan', 'label': '美团', 'url': APP},
            {'platform': 'dianping', 'label': '大众点评', 'url': DIANPING_APP},
        ],
    }))
    context.route('**/api/public/entries/ui-android/generations', lambda route: route.fulfill(json={
        'id': 'android-fixture', 'status': 'succeeded', 'result': TEXT,
    }))
    page = context.new_page()
    page.goto(base + '/t/ui-android')
    page.get_by_text('大众点评', exact=True).click()
    action = page.get_by_role('link', name='打开大众点评评价页')
    expect(action).to_be_visible()
    target = urlsplit(action.get_attribute('href'))
    params = parse_qs(target.query)
    assert (target.scheme, target.netloc) == ('dianping', 'ugcwrite')
    assert params['referid'] == ['shop123'] and params['star'] == ['50']
    assert json.loads(unquote(params['userdata'][0]))['content'] == TEXT
    assert not {'score', 'scores'}.intersection(params)
    expect(page.get_by_role('textbox')).to_have_count(0)
    page.evaluate("navigator.clipboard.writeText('未改动')")
    with page.expect_console_message(predicate=lambda message: 'dianping://ugcwrite' in message.text):
        action.click()
    assert page.evaluate('navigator.clipboard.readText()') == '未改动'
    page.screenshot(path=OUT / '点评-Android.png')
    report['passed'].append('Android 点评网页链接携带文案和总体五星，剪贴板不变')

    page.get_by_text('美团', exact=True).click()
    with page.expect_console_message(predicate=lambda message: 'imeituan://' in message.text and 'star=50' in message.text):
        page.get_by_role('button', name='打开美团评价页').click()
    assert page.evaluate('navigator.clipboard.readText()') == TEXT
    page.screenshot(path=OUT / '美团-Android.png')
    report['passed'].append('Android 美团自动复制后发起带五星的深链')
    context.close()


if __name__ == '__main__':
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    preview = subprocess.Popen(
        ['node', 'scripts/preview-admin.mjs'],
        env={**os.environ, 'ADMIN_PREVIEW_PORT': str(port)},
    )
    try:
        for _ in range(60):
            try:
                with urlopen(base, timeout=0.5):
                    break
            except URLError:
                if preview.poll() is not None:
                    raise RuntimeError('静态预览提前退出')
                time.sleep(0.1)
        else:
            raise RuntimeError('静态预览启动超时')
        verify(base)
    finally:
        preview.terminate()
        preview.wait(timeout=5)

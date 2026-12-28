import importlib.util
import json
import os
from pathlib import Path
import sys
import time
from playwright.sync_api import sync_playwright, expect

spec = importlib.util.spec_from_file_location('ui_evidence', Path(__file__).with_name('ui-evidence.py'))
evidence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evidence)
BASE = os.environ['UI_BASE_URL']
USERNAME = os.environ['UI_USERNAME']
PASSWORD = os.environ['UI_PASSWORD']
SCENARIO = sys.argv[1]


def login(page, wrong=False):
    page.goto(BASE + '/admin/login', wait_until='networkidle')
    page.get_by_label('账号', exact=True).fill(USERNAME)
    page.get_by_label('密码', exact=True).fill('incorrect-password' if wrong else PASSWORD)
    with page.expect_response(lambda response: response.url.endswith('/api/admin/auth/login')) as result:
        page.get_by_role('button', name='登录', exact=True).click()
    return result.value


def onboarding(page, context, records):
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()
    evidence.matrix(page, records, 'login')
    page.get_by_role('button', name='登录', exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('请输入账号')
    login(page, wrong=True)
    expect(page.get_by_role('alert')).to_contain_text('用户名或密码错误')
    evidence.capture(page, 'login-error', records)
    login(page)
    expect(page.get_by_role('heading', name='二维码入口', exact=True)).to_be_visible()
    expect(page.get_by_role('heading', name='还没有二维码入口')).to_be_visible()
    evidence.capture(page, 'codes-empty', records)
    assert page.evaluate('localStorage.length') == 0
    assert page.evaluate('sessionStorage.length') == 0
    cookie = next(item for item in context.cookies(BASE + '/api/admin/auth/refresh') if item['name'] == 'auto_praise_refresh')
    assert cookie['httpOnly'] and cookie['sameSite'] == 'Strict'
    previous_cookie = cookie['value']
    page.reload(wait_until='networkidle')
    expect(page.get_by_role('heading', name='二维码入口', exact=True)).to_be_visible()
    assert next(item for item in context.cookies(BASE + '/api/admin/auth/refresh') if item['name'] == 'auto_praise_refresh')['value'] != previous_cookie
    # 受控故障仅用于验证界面恢复，不作为正式业务数据或真实服务成功证据。
    pattern = '**/api/admin/devices?*'
    page.route(pattern, lambda route: route.fulfill(status=503, content_type='application/json', body='{"message":"验收故障：服务暂不可用"}'))
    page.reload(wait_until='networkidle')
    expect(page.get_by_role('alert')).to_contain_text('验收故障')
    evidence.capture(page, 'codes-error-retry', records)
    page.unroute(pattern)
    pending_routes = []
    page.route(pattern, lambda route: pending_routes.append(route))
    page.get_by_role('button', name='重新加载', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='正在读取')).to_be_visible()
    evidence.capture(page, 'codes-loading', records)
    for route in pending_routes:
        route.continue_()
    expect(page.get_by_role('heading', name='还没有二维码入口')).to_be_visible()
    page.unroute(pattern)
    page.get_by_role('link', name='新建二维码', exact=True).click()
    expect(page.get_by_role('heading', name='还没有门店')).to_be_visible()
    evidence.capture(page, 'stores-empty', records)
    page.get_by_role('button', name='新建门店', exact=True).click()
    expect(page.get_by_role('heading', name='还没有商家')).to_be_visible()
    page.get_by_role('button', name='新建商家', exact=True).click()
    dialog = page.get_by_role('dialog', name='新建商家')
    expect(dialog.get_by_label('商家名称', exact=True)).to_be_focused()
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    page.get_by_role('button', name='新建商家', exact=True).click()
    dialog.get_by_role('button', name='保存', exact=True).click()
    expect(dialog.get_by_role('alert')).to_contain_text('请输入商家名称')
    dialog.get_by_label('商家名称', exact=True).fill('验收商家 · 星河')
    evidence.capture(page, 'merchant-create-dialog', records)
    dialog.get_by_role('button', name='保存', exact=True).click()
    expect(dialog).not_to_be_visible()
    page.get_by_role('button', name='添加门店', exact=True).click()
    store = page.get_by_role('dialog', name='新建门店')
    store.get_by_label('门店名称', exact=True).fill('验收门店 · 人民路')
    store.get_by_role('button', name='保存', exact=True).click()
    expect(store).not_to_be_visible()
    page.get_by_role('link', name='前往门店', exact=True).click()
    page.get_by_role('button', name='创建二维码', exact=True).click()
    create = page.get_by_role('dialog', name='创建二维码')
    create.get_by_label('入口名称', exact=True).fill('收银台')
    create.get_by_role('button', name='保存', exact=True).click()
    preview = page.get_by_role('dialog', name='二维码预览')
    expect(preview.get_by_role('img')).to_be_visible()
    expect(preview.get_by_text('仅限本机预览', exact=False)).to_be_visible()
    url = preview.get_by_label('入口链接', exact=True).input_value()
    preview.get_by_role('button', name='复制链接', exact=True).click()
    expect(preview.get_by_role('status').filter(has_text='链接已复制')).to_be_visible()
    assert page.evaluate('navigator.clipboard.readText()') == url
    download_dir = Path('test/reports/ui-downloads'); download_dir.mkdir(parents=True, exist_ok=True)
    with page.expect_download() as information:
        preview.get_by_role('link', name='下载二维码', exact=True).click()
    output = download_dir / 'created-code.png'
    information.value.save_as(output)
    import cv2
    decoded, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(str(output)))
    assert decoded == url, '下载的二维码必须可解码为真实入口链接'
    page.set_viewport_size({'width': 1440, 'height': 900})
    evidence.capture(page, 'qr-preview-desktop', records)
    page.set_viewport_size({'width': 390, 'height': 844})
    evidence.capture(page, 'qr-preview-mobile', records)
    page.keyboard.press('Escape')
    expect(preview).not_to_be_visible()
    evidence.matrix(page, records, 'codes-populated')
    public = context.new_page(); public.set_viewport_size({'width': 390, 'height': 844})
    public.goto(url, wait_until='networkidle')
    expect(public.get_by_role('heading', name='评价服务尚未配置')).to_be_visible()
    expect(public.get_by_text('验收门店 · 人民路', exact=True)).to_be_visible()
    evidence.capture(public, 'public-setup-required', records)
    page.get_by_role('button', name='停用', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='入口已停用')).to_be_visible()
    public.reload(wait_until='networkidle')
    expect(public.get_by_role('heading', name='入口暂不可用')).to_be_visible()
    evidence.capture(public, 'public-disabled', records)
    page.get_by_role('button', name='启用', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='入口已启用')).to_be_visible()
    public.reload(wait_until='networkidle')
    expect(public.get_by_role('heading', name='评价服务尚未配置')).to_be_visible()
    public.close()
    page.get_by_role('button', name='退出登录', exact=True).click()
    expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()
    assert not any(item['name'] == 'auto_praise_refresh' for item in context.cookies(BASE + '/api/admin/auth/refresh'))


def roles(page, context, records):
    response = login(page)
    token = response.json()['accessToken']
    expect(page.get_by_role('heading', name='二维码入口', exact=True)).to_be_visible()
    assert page.get_by_role('link', name='商家管理', exact=True).count() == 0
    page.goto(BASE + '/admin/merchants', wait_until='networkidle')
    expect(page.get_by_role('heading', name='没有访问权限')).to_be_visible()
    evidence.capture(page, 'role-forbidden', records)
    page.get_by_role('link', name='门店管理', exact=True).click()
    expect(page.get_by_role('cell', name='A1', exact=True)).to_be_visible()
    assert page.get_by_role('cell', name='B1', exact=True).count() == 0
    evidence.matrix(page, records, 'operator-stores')
    page.emulate_media(reduced_motion='reduce')
    evidence.capture(page, 'reduced-motion', records)
    result = context.request.post(BASE + '/api/admin/auth/logout', headers={'Authorization': 'Bearer ' + token})
    assert result.status == 200
    page.get_by_role('link', name='二维码入口', exact=True).click()
    expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()
    expect(page.get_by_role('status').filter(has_text='登录已失效')).to_be_visible()
    evidence.capture(page, 'session-expired', records)
    import cv2
    target = json.loads(Path('test/reports/qr-api-proof.json').read_text(encoding='utf-8'))['url']
    decoded, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread('test/reports/qr-api-proof.png'))
    assert decoded == target


def edges(page, context, records):
    response = login(page)
    token = response.json()['accessToken']
    headers = {'Authorization': 'Bearer ' + token}
    stores = context.request.get(BASE + '/api/admin/stores', headers=headers).json()['items']
    assert stores
    import uuid
    for index in range(21):
        name = '入口边界长文案' * 7 if index == 20 else f'分页验收入口 {index + 1}'
        result = context.request.post(BASE + '/api/admin/devices', headers=headers,
                                      data={'storeId': stores[0]['id'], 'name': name, 'requestId': str(uuid.uuid4())})
        assert result.status == 201
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    expect(page.get_by_text('共 22 条', exact=True)).to_be_visible()
    page.get_by_role('button', name='下一页', exact=True).click()
    expect(page.get_by_text('2 / 2', exact=True)).to_be_visible()
    expect(page.get_by_role('row')).to_have_count(3)
    page.get_by_role('button', name='上一页', exact=True).click()
    expect(page.get_by_text('1 / 2', exact=True)).to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    evidence.capture(page, 'long-name-list', records)
    page.get_by_role('button', name='预览', exact=True).first.click()
    preview = page.get_by_role('dialog', name='二维码预览')
    expect(preview.get_by_role('img')).to_be_visible()
    for _ in range(8):
        page.keyboard.press('Tab')
        assert page.evaluate('''() => !!document.activeElement.closest('[role="dialog"]')''')
    preview.get_by_role('link', name='下载二维码', exact=True).scroll_into_view_if_needed()
    expect(preview.get_by_role('link', name='下载二维码', exact=True)).to_be_in_viewport()
    evidence.capture(page, 'long-name-dialog', records)
    page.keyboard.press('Escape')
    expect(preview).not_to_be_visible()


records = []; errors = []; failure = None
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1, locale='zh-CN',
                                  permissions=['clipboard-read', 'clipboard-write'], accept_downloads=True)
    page = context.new_page(); page.set_default_timeout(10000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        {'onboarding': onboarding, 'roles': roles, 'edges': edges}[SCENARIO](page, context, records)
        assert not errors, '存在未处理的页面脚本错误'
    except Exception as error:
        failure = str(error)
        page.screenshot(path=f'test/reports/ui-{SCENARIO}-failure.png', full_page=True)
    finally:
        evidence.write_report(SCENARIO, records, errors, 'FAIL' if failure else 'PASS', failure)
        context.close(); browser.close()
if failure:
    print(json.dumps({'scenario': SCENARIO, 'status': 'FAIL', 'reason': failure}, ensure_ascii=False)); sys.exit(1)
print(json.dumps({'scenario': SCENARIO, 'status': 'PASS', 'captures': len(records)}, ensure_ascii=False))

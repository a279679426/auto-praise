"""React/Semi acceptance against an isolated real API/database.
Only generation results and clipboard failures are controlled browser fixtures.
"""
import importlib.util
import secrets
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import uuid
from playwright.sync_api import sync_playwright, expect

spec = importlib.util.spec_from_file_location('ui_evidence', Path(__file__).with_name('ui-evidence.py'))
evidence = importlib.util.module_from_spec(spec); spec.loader.exec_module(evidence)
BASE = os.environ['UI_BASE_URL']; PASSWORD = os.environ['UI_PASSWORD']; USERNAME = os.environ['UI_USERNAME']; SCENARIO = sys.argv[1]

def login(page, wrong=False):
    page.goto(BASE + '/admin/login', wait_until='networkidle')
    page.get_by_label('账号', exact=True).fill(USERNAME)
    page.get_by_label('密码', exact=True).fill('incorrect-password' if wrong else PASSWORD)
    with page.expect_response(lambda r: r.url.endswith('/api/admin/auth/login')) as result:
        page.get_by_role('button', name='登录', exact=True).click()
    return result.value

def create_name(page, title, name):
    dialog = page.get_by_role('dialog', name=title, exact=True)
    dialog.get_by_label('名称', exact=True).fill(name)
    dialog.get_by_role('button', name='创建', exact=True).click()
    expect(dialog).not_to_be_visible()

def onboarding(page, context, records):
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()
    evidence.matrix(page, records, 'semi-login')
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.get_by_role('button', name='登录', exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('请输入账号')
    login(page, True); expect(page.get_by_role('alert')).to_contain_text('用户名或密码错误')
    login(page); expect(page.get_by_role('heading', name='还没有二维码入口')).to_be_visible()
    assert page.evaluate('localStorage.length') == 0 and page.evaluate('sessionStorage.length') == 0
    cookie = next(c for c in context.cookies() if c['name'] == 'auto_praise_refresh')
    assert cookie['httpOnly'] and cookie['sameSite'] == 'Strict'
    old = cookie['value']; page.reload(wait_until='networkidle')
    expect(page.get_by_role('heading', name='二维码入口', exact=True)).to_be_visible()
    assert next(c for c in context.cookies() if c['name'] == 'auto_praise_refresh')['value'] != old
    pattern = '**/api/admin/devices?*'
    page.route(pattern, lambda route: route.fulfill(status=503, content_type='application/json', body='{"message":"验收故障：服务暂不可用"}'))
    page.reload(wait_until='networkidle'); expect(page.get_by_role('alert')).to_contain_text('验收故障')
    page.unroute(pattern); page.get_by_role('button', name='重试', exact=True).click()
    expect(page.get_by_role('heading', name='还没有二维码入口')).to_be_visible()
    page.get_by_role('button', name='门店二维码', exact=True).click()
    expect(page.get_by_role('heading', name='还没有门店')).to_be_visible()
    page.get_by_role('button', name='新建门店', exact=True).click()
    expect(page.get_by_role('heading', name='还没有商家')).to_be_visible()
    page.get_by_role('button', name='新建商家', exact=True).click()
    dialog = page.get_by_role('dialog', name='新建商家', exact=True)
    expect(dialog.get_by_label('名称', exact=True)).to_be_focused()
    page.keyboard.press('Escape'); expect(dialog).not_to_be_visible()
    page.get_by_role('button', name='新建商家', exact=True).click()
    dialog.get_by_role('button', name='创建', exact=True).click()
    expect(dialog.get_by_role('alert')).to_contain_text('请输入名称')
    evidence.capture(page, 'semi-merchant-dialog', records)
    create_name(page, '新建商家', '验收商家 · 星河')
    page.get_by_role('button', name='添加门店', exact=True).click(); create_name(page, '新建门店', '验收门店 · 人民路')
    merchant = page.get_by_role('row').filter(has_text='验收商家 · 星河')
    expect(merchant.get_by_role('gridcell', name='1', exact=True)).to_be_visible()
    merchant_search = page.get_by_role('textbox', name='搜索商家名称')
    merchant_search.fill('星河')
    merchant_search.press('Enter')
    expect(merchant).to_be_visible()
    expect(page.locator('.list-pager')).to_contain_text('共 1 条')
    evidence.capture(page, 'semi-merchants', records)
    page.get_by_role('button', name='前往门店', exact=True).click()
    expect(page.get_by_role('button', name='查看全部商家门店')).to_be_visible()
    expect(page.get_by_role('row').filter(has_text='验收门店 · 人民路')).to_be_visible()
    evidence.capture(page, 'semi-stores', records)
    page.get_by_role('button', name='评价设置', exact=True).click()
    settings = page.get_by_role('dialog', name='评价设置', exact=True)
    settings.get_by_label('美团评价链接', exact=True).fill('https://links.example.org/first')
    settings.get_by_label('大众点评评价链接', exact=True).fill('http://m.dianping.com/')
    settings.get_by_role('button', name='提交审核', exact=True).click(); expect(settings).not_to_be_visible()
    page.get_by_role('button', name='审核链接').click()
    review = page.get_by_role('dialog', name='审核评价链接')
    expect(review.get_by_role('link', name='核对美团链接')).to_have_attribute('href', 'https://links.example.org/first')
    expect(review.get_by_role('link', name='核对大众点评链接')).to_have_attribute('href', 'http://m.dianping.com/')
    expect(review.get_by_role('button', name='驳回')).to_be_disabled()
    review.get_by_label('驳回原因').focus()
    page.wait_for_function("""() => document.getAnimations().every(animation =>
        !Number.isFinite(animation.effect?.getComputedTiming().endTime) ||
        animation.playState !== 'running')""")
    evidence.capture(page, 'semi-review-link-pending', records)
    original_viewport = page.viewport_size
    page.set_viewport_size({'width': 390, 'height': 844})
    evidence.capture(page, 'semi-review-link-mobile', records)
    page.set_viewport_size(original_viewport)
    review.get_by_label('驳回原因').fill('请核对门店')
    review.get_by_role('button', name='驳回').click()
    expect(review).not_to_be_visible()
    expect(page.get_by_text('已驳回', exact=True)).to_be_visible()
    page.get_by_role('button', name='评价设置', exact=True).click()
    expect(settings.get_by_role('status')).to_contain_text('请核对门店')
    settings.get_by_label('美团评价链接', exact=True).fill('https://links.example.org/verified')
    settings.get_by_label('大众点评评价链接', exact=True).fill('https://links.example.org/dianping')
    settings.get_by_role('button', name='提交审核', exact=True).click(); expect(settings).not_to_be_visible()
    page.get_by_role('button', name='生成二维码', exact=True).click()
    preview = page.get_by_role('dialog', name='二维码', exact=True)
    expect(preview.locator('.qr-image img')).to_be_visible()
    expect(preview.get_by_text('当前链接仅本机可访问')).to_be_visible()
    expect(preview.get_by_role('button', name='复制链接', exact=True)).to_have_count(0)
    expect(preview.get_by_text('https://', exact=False)).to_have_count(0)
    with page.expect_download() as download: preview.get_by_role('link', name='下载二维码', exact=True).click()
    output = Path('test/reports/ui-downloads/semi-code.png'); output.parent.mkdir(parents=True, exist_ok=True); download.value.save_as(output)
    import cv2
    url, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(str(output)))
    assert url.startswith(BASE + '/t/')
    evidence.capture(page, 'semi-qr-preview', records)
    page.keyboard.press('Escape'); expect(preview).not_to_be_visible()
    page.get_by_role('button', name='查看二维码', exact=True).click()
    expect(preview.locator('.qr-image img')).to_be_visible()
    with page.expect_download() as reopened:
        preview.get_by_role('link', name='下载二维码', exact=True).click()
    assert Path(reopened.value.path()).read_bytes() == output.read_bytes()
    page.keyboard.press('Escape'); expect(preview).not_to_be_visible()
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    evidence.matrix(page, records, 'semi-codes')
    public = context.new_page()
    # 拦截生成请求，浏览器验收不调用外部服务。
    public.route('**/api/public/entries/*/generations', lambda route: route.fulfill(json={
        'id': 'fixture-task', 'status': 'succeeded', 'result': '双人套餐有两碗牛肉面，还配了两杯柠檬茶。', 'message': '',
    }))
    public.goto(url, wait_until='networkidle')
    expect(public.get_by_role('heading', name='评价入口尚未配置')).to_be_visible()
    def published_platforms():
        return public.request.get(BASE + '/api/public/entries/' + url.rsplit('/', 1)[1]).json()['platforms']
    assert published_platforms() == []
    page.goto(BASE + '/admin/stores', wait_until='networkidle')
    page.get_by_role('button', name='审核链接').click()
    review.get_by_role('button', name='通过并生效').click()
    expect(review).not_to_be_visible()
    assert [item['url'] for item in published_platforms()] == ['https://links.example.org/verified', 'https://links.example.org/dianping']
    public.reload(wait_until='networkidle')
    text = '双人套餐有两碗牛肉面，还配了两杯柠檬茶。'
    expect(public.get_by_text(text, exact=True)).to_have_count(0)
    expect(public.get_by_role('textbox')).to_have_count(0)
    expect(public.get_by_role('group', name='选择评价平台')).to_be_visible()
    expect(public.get_by_role('radio')).to_have_count(2)
    assert public.locator('.review-platform-tile img').evaluate_all('images => images.every(i => i.complete && i.naturalWidth > 0)')
    evidence.matrix(public, records, 'semi-public-platforms')
    with public.expect_request(lambda req: req.method == 'POST' and req.url.endswith('/generations')):
        public.get_by_role('radio', name='大众点评').check()
    direct_open = public.get_by_role('button', name='打开大众点评评价页')
    context.route('https://links.example.org/dianping', lambda route: route.fulfill(body='已进入模拟门店'))
    with context.expect_page() as opened:
        direct_open.click()
    opened.value.wait_for_url('https://links.example.org/dianping')
    opened.value.close()
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    page.get_by_role('button', name='停用', exact=True).click(); expect(page.get_by_role('button', name='启用', exact=True)).to_be_visible()
    public.reload(wait_until='networkidle'); expect(public.get_by_role('alert')).to_be_visible()
    page.get_by_role('button', name='启用', exact=True).click(); expect(page.get_by_role('button', name='停用', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name='文案设置', exact=True)).to_have_count(0)
    public.reload(wait_until='networkidle')
    public.get_by_role('radio', name='大众点评').check()
    expect(public.get_by_role('button', name='打开大众点评评价页')).to_be_enabled()
    public.get_by_role('radio', name='美团').check()
    action = public.get_by_role('button', name='打开美团评价页')
    expect(public.get_by_text(text, exact=True)).to_have_count(0)
    expect(public.get_by_role('textbox')).to_have_count(0)
    context.route('https://links.example.org/verified', lambda route: route.fulfill(body='已进入模拟门店'))
    with context.expect_page() as opened:
        action.click()
    opened.value.wait_for_url('https://links.example.org/verified')
    opened.value.close()
    expect(public.get_by_role('status')).to_have_text('文案已复制，请在评价页粘贴并核对评分。')
    assert public.evaluate('navigator.clipboard.readText()') == text
    public.evaluate("() => { navigator.clipboard.writeText = async () => { throw new Error('denied') }; }")
    before = len(context.pages); action.click()
    expect(public.get_by_role('status')).to_have_text('复制失败，请允许浏览器使用剪贴板后重试。')
    assert len(context.pages) == before, '复制失败时不能留下空白窗口'
    evidence.matrix(public, records, 'semi-public-review-action')
    editor_link = 'imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=123'
    dianping_editor_link = 'dianping://picassobox?contenttype=1&food=1&refertype=0&checkdraft=true&ismodal=true&referid=shop123&dotsource=200&picassoid=ugc-addcontent-post%2Findex-bundle.js&loadstrategy=1&present=true&isShowLoading=false&notitlebar=1&needLogin=true&isshowloading=true&divaminversion=1.1.1137&disabledroplet=true'
    public.route('**/api/public/entries/' + url.rsplit('/', 1)[1], lambda route: route.fulfill(json={
        'storeName': '验收门店', 'status': 'setup_required',
        'platforms': [{'platform': 'meituan', 'label': '美团', 'url': editor_link},
                      {'platform': 'dianping', 'label': '大众点评', 'url': dianping_editor_link}],
    }))
    public.reload(wait_until='networkidle')
    public.get_by_text('美团', exact=True).click()
    editor = public.get_by_role('link', name='打开美团评价页')
    expect(editor).to_have_attribute('href', editor_link)
    assert editor.get_attribute('target') is None
    public.get_by_text('大众点评', exact=True).click()
    dianping_editor = public.get_by_role('link', name='打开大众点评评价页')
    expect(dianping_editor).to_have_attribute('href', dianping_editor_link)
    assert dianping_editor.get_attribute('target') is None
    expect(public.get_by_role('textbox')).to_have_count(0)
    public.close()
    page.get_by_role('button', name='退出登录', exact=True).click(); expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()

def edges(page, context, records):
    token = login(page).json()['accessToken']; headers = {'Authorization':'Bearer ' + token}
    stores = context.request.get(BASE + '/api/admin/stores', headers=headers).json()['items']; assert stores
    original = context.request.get(BASE + '/api/admin/devices', headers=headers).json()['items'][0]
    for i in range(21):
        response = context.request.post(BASE + '/api/admin/devices', headers=headers, data={'storeId': stores[0]['id'], 'name': '入口边界长名称' * 8 if i == 20 else f'分页入口 {i+1}', 'requestId':str(uuid.uuid4())}); assert response.status == 201
    page.goto(BASE + '/admin/codes', wait_until='networkidle')
    rows = page.locator('.semi-table-tbody .semi-table-row')
    expect(rows).to_have_count(10)
    page.get_by_role('button', name='下一页').click()
    expect(rows).to_have_count(10)
    page.get_by_label('每页条数').select_option('20')
    expect(rows).to_have_count(20)
    page.get_by_role('button', name='下一页').click()
    expect(rows).to_have_count(2)
    search = page.get_by_role('textbox', name='搜索入口名称或编码')
    search.fill('入口边界长名称')
    search.press('Enter')
    expect(rows).to_have_count(1)
    expect(page.locator('.list-pager')).to_contain_text('共 1 条')
    search.clear()
    expect(rows).to_have_count(20)
    expect(page.locator('.list-pager')).to_contain_text('共 22 条')
    page.goto(BASE + '/admin/codes?preview=' + original['id'], wait_until='networkidle')
    original_preview = page.get_by_role('dialog', name='二维码', exact=True)
    expect(original_preview.locator('.qr-image img')).to_be_visible()
    page.keyboard.press('Escape')
    expect(original_preview).not_to_be_visible()
    evidence.matrix(page, records, 'semi-long-list')
    page.get_by_role('button', name='查看二维码', exact=True).first.click(); dialog = page.get_by_role('dialog', name='二维码', exact=True)
    expect(dialog.locator('.qr-image img')).to_be_visible()
    for _ in range(8):
        page.keyboard.press('Tab'); assert page.evaluate("!!document.activeElement.closest('[role=dialog]')"), '焦点必须留在弹窗'
    evidence.capture(page, 'semi-mobile-long-dialog', records)
    page.keyboard.press('Escape'); expect(dialog).not_to_be_visible()

def nfc(page, context, records):
    def post(path, data, status=200, token=None):
        headers = {'Authorization': 'Bearer ' + token} if token else {}
        reply = context.request.post(BASE + '/api/' + path, headers=headers, data=data)
        assert reply.status == status, f'{path} returned {reply.status}'
        return reply.json()

    def select(dialog, label, value):
        dialog.get_by_role('combobox', name=label, exact=True).click()
        page.get_by_role('option').filter(has_text=value).first.click()

    login(page)
    page.get_by_role('link', name='NFC 写卡').click()
    page.get_by_role('button', name='终端', exact=True).click()
    phones = []
    for name in ('测试手机一', '测试手机二'):
        pairing = post('nfc-terminal/pairing-sessions', {'requestId': str(uuid.uuid4()), 'deviceInfo': {
            'manufacturer': 'test', 'model': 'NFC213 验收', 'osVersion': 'Android', 'sdkInt': 31, 'appVersion': '0.3.5', 'nfcSupported': True}}, 201)
        page.get_by_role('button', name='配对终端').click()
        dialog = page.get_by_role('dialog', name='配对终端')
        dialog.get_by_label('手机配对码').fill(pairing['pairCode'])
        dialog.get_by_label('终端名称').fill(name)
        select(dialog, '授权门店', 'A1')
        dialog.get_by_role('heading', name='配对终端').click()
        dialog.get_by_role('button', name='确认配对').click()
        expect(dialog).not_to_be_visible()
        token = secrets.token_urlsafe(32)
        binding = post('nfc-terminal/pairing-sessions/complete', {'requestId': str(uuid.uuid4()), 'sessionId': pairing['sessionId'],
            'sessionSecret': pairing['sessionSecret'], 'terminalToken': token})
        phones.append((token, binding['terminal']['id']))
        expect(page.get_by_text(name, exact=True)).to_be_visible()

    page.get_by_role('button', name='写卡任务', exact=True).click()
    for index, name in enumerate(('测试手机一', '测试手机二'), start=1):
        page.get_by_role('button', name='新建任务').click()
        dialog = page.get_by_role('dialog', name='新建写卡任务')
        select(dialog, '门店', 'A1'); select(dialog, '写卡终端', name)
        dialog.get_by_text('使用自定义网址').click()
        dialog.get_by_label('HTTPS 网址').fill(f'https://example.org/f/{index}')
        dialog.get_by_role('button', name='派发任务').click()
        expect(dialog).not_to_be_visible()
        expect(page.get_by_text(f'https://example.org/f/{index}', exact=True)).to_be_visible()

    attempts = []
    for token, terminal in phones:
        post('nfc-terminal/heartbeat', {'requestId': str(uuid.uuid4()), 'phase':'IDLE','nfcEnabled': True,'foreground': True,
            'sessionEnabled': True, 'activeAttemptId':None, 'lastAcceptedSequence':0}, token=token)
        result = post('nfc-terminal/tasks/claim', {'requestId': str(uuid.uuid4()), 'phase':'IDLE','nfcEnabled':True,'foreground':True}, token=token)['assignment']
        assert result['task']['terminalId'] == terminal and result['task']['slotHeld']
        attempts.append(result['attemptId'])
    assert len(set(attempts)) == 2
    for index in (1, 2):
        expect(page.get_by_role('row').filter(has_text=f'https://example.org/f/{index}')).to_contain_text('已领取')
    page.get_by_role('button', name='详情').first.click()
    expect(page.get_by_role('dialog', name='写卡详情')).to_contain_text('已领取')
    page.get_by_role('button', name='关闭', exact=True).click()
    evidence.capture(page, 'semi-nfc-tasks', records)

    page.get_by_role('button', name='卡片记录').click()
    report = {'requestId': str(uuid.uuid4()), 'purpose':'DETECTION',
        'observedAt': datetime.now(timezone.utc).isoformat(),
        'observation': {'sampleLabel':'F-READ-001','techList':['android.nfc.tech.NfcA'],'uid':'04AABBCC',
            'ndefType':'org.nfcforum.ndef.type2','maxSizeBytes':137,'writable':True,'readOutcome':'OK','existingContent':'EMPTY','recordCount':0},
        'readbackUrl':None,'liveRead':True,'recordsTotal':0,'uriRecordCount':0}
    post('nfc-terminal/detections', report, 201, phones[0][0])
    card = page.get_by_role('row').filter(has_text='04AABBCC')
    expect(card).to_have_count(1)
    expect(card).to_contain_text('137 B')
    expect(card).to_contain_text('未连接')
    expect(card.get_by_role('button', name='修改')).to_be_disabled()
    search = page.get_by_role('textbox', name='搜索标签编号或终端')
    search.fill('不存在的编号')
    search.press('Enter')
    expect(page.get_by_text('没有匹配的记录')).to_be_visible()
    search.fill('04aabbcc')
    search.press('Enter')
    expect(card).to_have_count(1)
    connection = page.get_by_label('连接状态', exact=True)
    connection.select_option('connected')
    expect(page.get_by_text('没有匹配的记录')).to_be_visible()
    connection.select_option('disconnected')
    expect(card).to_have_count(1)
    expect(page.locator('.list-summary')).to_contain_text('未连接')
    connection.select_option('')
    evidence.capture(page, 'semi-nfc-cards', records)
    session = str(uuid.uuid4())
    post('nfc-terminal/cards/presence', {'action':'open','sessionId':session,'report':report}, 200, phones[0][0])
    expect(card).to_contain_text('已连接')
    card.get_by_role('button', name='修改').click()
    edit = page.get_by_role('dialog', name='修改卡片网址')
    expect(edit.get_by_label('写入网址')).to_be_enabled()
    evidence.capture(page, 'semi-nfc-card-connected', records)
    post('nfc-terminal/cards/presence', {'action':'close','sessionId':session}, 200, phones[0][0])
    expect(edit.get_by_label('写入网址')).to_be_disabled()
    expect(edit.get_by_label('覆盖原因')).to_be_disabled()
    expect(edit.get_by_label('授权门店')).to_be_disabled()
    expect(edit.get_by_role('button', name='提交写入')).to_be_disabled()
    evidence.capture(page, 'semi-nfc-card-disconnected', records)
    edit.get_by_role('button', name='取消').click()
    expect(card).to_have_count(1)

    page.get_by_role('button', name='批次进度').click()
    files = [
        {'name':'batch.csv','mimeType':'text/csv','buffer':b'sequence,url\n1,https://example.org/f/batch\n2,https://example.org/f/batch\n'},
        str(Path('test/fixtures/nfc-import/valid.xlsx').resolve()),
    ]
    for file in files:
        page.get_by_role('button', name='批量导入').click()
        dialog = page.get_by_role('dialog', name='批量导入')
        select(dialog, '门店', 'A1'); select(dialog, '写卡终端', '测试手机一')
        dialog.get_by_label('导入文件').set_input_files(file)
        dialog.get_by_role('button', name='预检文件').click()
        expect(dialog.get_by_text('行通过预检', exact=False)).to_be_visible()
        dialog.get_by_role('button', name='确认创建批次').click()
        expect(dialog).not_to_be_visible()
    expect(page.get_by_role('button', name='查看任务')).to_have_count(2)
    page.get_by_role('button', name='暂停', exact=True).first.click()
    page.get_by_role('dialog', name='暂停批次').get_by_role('button', name='确认').click()
    expect(page.get_by_role('button', name='继续', exact=True)).to_be_visible()
    page.get_by_role('button', name='查看任务').first.click()
    expect(page.get_by_role('button', name='返回批次')).to_be_visible()
    page.set_viewport_size({'width':390,'height':844})
    evidence.capture(page, 'semi-nfc-mobile', records)


def roles(page, context, records):
    token = login(page).json()['accessToken']
    expect(page.get_by_role('heading', name='二维码入口', exact=True)).to_be_visible()
    expect(page.get_by_role('link', name='商家', exact=True)).to_have_count(0)
    page.goto(BASE + '/admin/merchants', wait_until='networkidle'); expect(page.get_by_role('heading', name='无权访问此页面')).to_be_visible()
    page.get_by_role('link', name='门店', exact=True).click()
    expect(page.get_by_text('A1', exact=True)).to_be_visible(); expect(page.get_by_text('B1', exact=True)).to_have_count(0)
    expect(page.get_by_role('button', name='新建门店')).to_have_count(0); expect(page.get_by_role('button', name='评价设置')).to_have_count(0)
    evidence.capture(page, 'semi-operator-stores', records)
    response = context.request.post(BASE + '/api/admin/auth/logout', headers={'Authorization':'Bearer '+token, 'X-Client-Type':'browser'}); assert response.ok
    page.reload(wait_until='networkidle'); expect(page.get_by_role('heading', name='登录商家后台')).to_be_visible()

records=[]; errors=[]; failure=None
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':900},locale='zh-CN',permissions=['clipboard-read','clipboard-write'],accept_downloads=True)
    page=context.new_page(); page.set_default_timeout(10000); page.on('pageerror',lambda error:errors.append(str(error)))
    try:
        {'onboarding':onboarding,'edges':edges,'roles':roles,'nfc':nfc}[SCENARIO](page,context,records)
        assert not errors, str(errors)
    except Exception as error:
        failure=str(error); page.screenshot(path=f'test/reports/ui-semi-{SCENARIO}-failure.png',full_page=True)
    finally:
        evidence.write_report('semi-'+SCENARIO,records,errors,'FAIL' if failure else 'PASS',failure); context.close();browser.close()
if failure:
    print(json.dumps({'scenario':SCENARIO,'status':'FAIL','reason':failure},ensure_ascii=False));sys.exit(1)
print(json.dumps({'scenario':SCENARIO,'status':'PASS','captures':len(records)},ensure_ascii=False))

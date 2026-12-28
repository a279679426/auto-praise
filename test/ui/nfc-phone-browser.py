"""Use the real Semi UI against the isolated phone lab."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = os.environ['UI_BASE_URL']
action = json.loads(os.environ['NFC_BROWSER_ACTION'])
reports = Path('test/reports/android-stage-e')

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 960})
    try:
        page.goto(base + '/admin/login', wait_until='networkidle')
        page.get_by_label('账号', exact=True).fill('manager_a')
        page.get_by_label('密码', exact=True).fill(os.environ['UI_PASSWORD'])
        page.get_by_role('button', name='登录', exact=True).click()
        page.get_by_role('link', name='NFC 写卡').click()

        def choose(dialog, label, value):
            dialog.get_by_role('combobox', name=label, exact=True).click()
            page.get_by_role('option').filter(has_text=value).first.click()

        if action['kind'] == 'pair':
            page.get_by_role('button', name='终端', exact=True).click()
            page.get_by_role('button', name='配对终端').click()
            dialog = page.get_by_role('dialog', name='配对终端')
            dialog.get_by_label('手机配对码').fill(action['code'])
            dialog.get_by_label('终端名称').fill('F 真机联调')
            choose(dialog, '授权门店', 'A1')
            dialog.get_by_role('heading', name='配对终端').click()
            with page.expect_response(lambda res: res.url.endswith('/api/admin/nfc/pairings/confirm')) as response:
                dialog.get_by_role('button', name='确认配对').click()
            if not response.value.ok:
                raise RuntimeError('Pairing confirmation failed')
            expect(dialog).not_to_be_visible()
            print(json.dumps({'confirmed': True}))
        elif action['kind'] == 'dispatch':
            page.get_by_role('button', name='新建任务').click()
            dialog = page.get_by_role('dialog', name='新建写卡任务')
            choose(dialog, '门店', 'A1')
            choose(dialog, '写卡终端', 'F 真机联调')
            dialog.get_by_text('使用自定义网址').click()
            dialog.get_by_label('HTTPS 网址').fill('https://example.org/f/phone')
            with page.expect_response(lambda res: res.url.endswith('/api/admin/nfc/tasks') and res.request.method == 'POST') as response:
                dialog.get_by_role('button', name='派发任务').click()
            if not response.value.ok:
                raise RuntimeError('Task dispatch failed')
            expect(dialog).not_to_be_visible()
            expect(page.get_by_text('https://example.org/f/phone', exact=True)).to_be_visible()
            print(json.dumps({'taskId': response.value.json()['id']}))
        elif action['kind'] == 'verify':
            task = page.get_by_role('row').filter(has_text='https://example.org/f/phone').first
            expect(task).to_contain_text('写入成功')
            task.get_by_role('button', name='详情').click()
            dialog = page.get_by_role('dialog', name='写卡详情')
            expect(dialog).to_contain_text('读回一致')
            expect(dialog).to_contain_text('确认移卡')
            page.screenshot(path=str(reports / 'f-browser-verified.png'))
            if action.get('verifyDetection'):
                dialog.get_by_role('button', name='关闭', exact=True).last.click()
                page.get_by_role('button', name='卡片记录', exact=True).click()
                detection = page.get_by_role('row').filter(has_text='https://example.org/f/phone').first
                expect(detection).to_contain_text('137 B')
                expect(detection).to_contain_text('F 真机联调')
                page.screenshot(path=str(reports / 'f-browser-detection.png'))
            print(json.dumps({'verified': True, 'detectionVerified': bool(action.get('verifyDetection'))}))
    finally:
        browser.close()

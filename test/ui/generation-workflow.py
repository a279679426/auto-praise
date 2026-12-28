import importlib.util
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
spec = importlib.util.spec_from_file_location('evidence', Path(__file__).with_name('ui-evidence.py'))
evidence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evidence)
base = os.environ['UI_BASE_URL']
records, errors = [], []
status, reason = 'FAIL', None
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'])
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto(base + '/t/' + os.environ['UI_ENTRY_CODE'])
        context.route('https://links.example.org/meituan', lambda route: route.fulfill(body='验收门店'))

        def open_and_read_clipboard():
            page.get_by_role('radio', name='美团').check()
            action = page.get_by_role('button', name='打开美团评价页')
            expect(action).to_be_enabled(timeout=15000)
            expect(page.get_by_role('textbox')).to_have_count(0)
            with context.expect_page() as opened:
                action.click()
            opened.value.wait_for_url('https://links.example.org/meituan')
            opened.value.close()
            expect(page.get_by_role('status')).to_contain_text('文案已复制')
            return page.evaluate('navigator.clipboard.readText()')

        original = open_and_read_clipboard()
        assert '茶饮' in original
        expect(page.get_by_text(original, exact=True)).to_have_count(0)
        page.reload()
        assert open_and_read_clipboard() == original
        evidence.matrix(page, records, 'generation-result')
        assert not errors
        status = 'PASS'
    except Exception as error:
        reason = str(error)
        raise
    finally:
        evidence.write_report('generation', records, errors, status, reason)
        browser.close()

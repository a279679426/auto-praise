"""Verify built PublicEntry with preview-meituan-prefill.mjs running on port 4178."""
import json
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parents[1] / 'reports/meituan-prefill-20261125-round2'
out.mkdir(parents=True, exist_ok=True)
base = 'http://127.0.0.1:4178'
expected = json.load(urlopen(base + '/fixture'))['text']
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    page = browser.new_page(user_agent='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36', viewport={'width': 390, 'height': 844})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(base + '/t/meituan-test')
    page.wait_for_load_state('networkidle')
    page.get_by_role('radio', name='美团', exact=True).check()
    button = page.get_by_role('button', name='打开美团评价页', exact=True)
    button.wait_for(state='visible')
    assert page.get_by_role('link', name='打开美团评价页', exact=True).count() == 0
    assert '自动复制文案' in page.get_by_role('status').inner_text()
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    cdp = page.context.new_cdp_session(page)
    cdp.send('Page.enable')
    navigations = []
    cdp.on('Page.frameRequestedNavigation', lambda event: navigations.append(event['url']))
    button.click(no_wait_after=True)
    page.wait_for_timeout(300)
    url = next(value for value in navigations if value.startswith('imeituan://'))
    params = parse_qs(urlparse(url).query)
    assert params['mrn_biz'] == ['group']
    assert params['mrn_entry'] == ['review-edit-page']
    assert params['star'] == ['50']
    assert 'content' not in params
    assert page.evaluate('navigator.clipboard.readText()') == expected
    page.screenshot(path=str(out / 'publicentry-restored.png'), full_page=True)
    page.get_by_role('radio', name='大众点评', exact=True).check()
    dp = page.get_by_role('link', name='打开大众点评评价页', exact=True)
    dp.wait_for()
    dp_params = parse_qs(urlparse(dp.get_attribute('href')).query)
    assert json.loads(unquote(dp_params['userdata'][0]))['content'] == expected
    assert not errors, errors
    result = dict(defaultMeituanRatingRouteRestored=True, clipboardExactMatch=True, androidDianping=True, generatedUrl=url, expected=expected, consoleErrors=errors)
    page.goto(base + '/meituan-prefill-experiment')
    page.wait_for_load_state('networkidle')
    experiment = page.get_by_role('link', name='测试文案入口')
    alternate = parse_qs(urlparse(experiment.get_attribute('href')).query)
    assert alternate['content'] == [expected]
    assert alternate['mrn_biz'] == ['meishi']
    result['separateExperimentalPage'] = True
    page.close()
    ios = browser.new_page(user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')
    ios.goto(base + '/t/meituan-test')
    ios.wait_for_load_state('networkidle')
    ios.get_by_role('radio', name='美团', exact=True).check()
    ios.get_by_role('button', name='打开美团评价页', exact=True).wait_for(state='visible')
    assert ios.get_by_role('link', name='打开美团评价页', exact=True).count() == 0
    result['iosCopyFallback'] = True
    browser.close()
    (out / 'publicentry-restored.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({k: v for k, v in result.items() if k not in ['generatedUrl', 'expected']}, ensure_ascii=False))

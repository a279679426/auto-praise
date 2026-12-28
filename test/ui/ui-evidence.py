import json
from pathlib import Path

OUT = Path('test/reports/ui-after')
OUT.mkdir(parents=True, exist_ok=True)
AXE = Path('apps/admin/node_modules/axe-core/axe.min.js').read_text(encoding='utf-8')


def capture(page, name, records, accessibility=True):
    page.screenshot(path=str(OUT / (name + '.png')), full_page=True)
    geometry = page.evaluate('''() => ({
      width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
      performance: { navigationMs: performance.getEntriesByType('navigation')[0]?.duration,
        resources: performance.getEntriesByType('resource').length },
      boxes: [...document.querySelectorAll('main,.login-panel,.sidebar,.records,.entry-panel,[role="dialog"]')]
        .filter(e => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1)
        .map(e => { const b=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,class:e.className,
          left:b.left,right:b.right,width:b.width,height:b.height,display:s.display,position:s.position,overflow:s.overflow}; })
    })''')
    failures = [item for item in geometry['boxes'] if item['left'] < -1 or item['right'] > geometry['width'] + 1]
    assert geometry['scrollWidth'] <= geometry['width'] + 1, f'{name} 横向溢出'
    assert not failures, f'{name} 容器超出视口：{failures}'
    violations = []
    if accessibility:
        page.evaluate(AXE)
        violations = page.evaluate('''async () => (await axe.run(document, {
          runOnly: {type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}
        })).violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))''')
    records.append({'name': name, 'geometry': geometry, 'axeViolations': violations})
    assert not violations, f'{name} 无障碍检测失败：{violations}'


def matrix(page, records, name):
    for width, height in [(1920, 1080), (1440, 900), (1280, 800), (1024, 768), (768, 1024), (390, 844), (360, 800)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_timeout(80)
        capture(page, f'{name}-{width}', records, accessibility=width in (1440, 390))


def write_report(name, records, errors, status, reason=None):
    Path(f'test/reports/ui-{name}.json').write_text(json.dumps({
        'status': status, 'reason': reason, 'captures': records, 'unhandledScriptErrors': errors,
        'testData': '真实隔离 PostgreSQL 中的合成数据，非正式商家数据',
    }, ensure_ascii=False, indent=2), encoding='utf-8')

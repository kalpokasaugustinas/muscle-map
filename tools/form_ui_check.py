# drives the "adjust form" panel like a user: opens it for every supported exercise, drags every dot with the mouse,
# checks that the dot follows, the values stay in range, reset works and the training schedule is untouched.
# usage: python tools/form_ui_check.py [out_dir] [part/parts]     (out_dir = also save screenshots; 1/3 = first third,
# run the parts at the same time to save time)
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

part, parts = (int(x) for x in sys.argv[2].split('/')) if len(sys.argv) > 2 else (1, 1)
root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if out: out.mkdir(parents=True, exist_ok=True)
bad = []


def ready(page, name):
    # open the page with an exercise selected and the model loaded
    page.goto((root / 'index.html').as_uri() + '#ex=' + name, wait_until='domcontentloaded', timeout=60000)
    page.wait_for_function('window.mmTest && !document.getElementById("loading")', timeout=60000)


dot = '''i => { const e = document.querySelectorAll('.fdot')[i].getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; }'''
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = b.new_page(viewport={'width': 1700, 'height': 950})
    page.on('pageerror', lambda e: bad.append('page error: ' + str(e)))
    ready(page, 'Lat pulldown')
    before = page.evaluate('JSON.stringify(localStorage)')
    page.click('#form-open')
    specs = page.evaluate('mmTest.formSpecs()')
    for spec in specs[part - 1::parts]:
        name = spec['name']
        page.evaluate('n => mmTest.form(n, {})', name)   # selects the exercise and opens the panel
        page.wait_for_timeout(1300)                      # blend into the pose
        n = page.locator('.fdot').count()
        for i in range(n):
            page.click('[data-f=reset]') if page.locator('[data-f=reset]').is_enabled() else None
            page.evaluate('i => mmTest.holdDot(i)', i)   # rep moves to this dot's moment
            page.wait_for_timeout(500)
            x, y = page.evaluate(dot, i)
            ps = page.evaluate('i => mmTest.dotInfo(i)', i)
            moved = False
            # try both directions along the way the dot can go
            for sgn in (1, -1):
                dx, dy = (sgn * ps['dir'][0] * 30, sgn * ps['dir'][1] * 30)
                page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx / 2, y + dy / 2); page.mouse.move(x + dx, y + dy)
                page.wait_for_timeout(350)
                x2, y2 = page.evaluate(dot, i)
                vals = page.evaluate('i => mmTest.dotInfo(i)', i)
                page.mouse.up()
                if any(not (q['min'] - 1e-6 <= q['v'] <= q['max'] + 1e-6) for q in vals['params']): bad.append(f'{name} dot {i}: out of range')
                if ((x2 - x) * dx + (y2 - y) * dy) / 900 > 0.5: moved = True
                x, y = x2, y2
            if not moved: bad.append(f'{name} dot {i} ({[q["k"] for q in ps["params"]]}): does not follow the mouse, at {x:.0f},{y:.0f}')
        if out: page.screenshot(path=str(out / (''.join(c if c.isalnum() else '_' for c in name).lower() + '.png')))
        rows = page.locator('.fr-row').count()
        if not rows: bad.append(f'{name}: no results')
        print('ui', name, 'dots', n, 'rows', rows)
    page.click('[data-f=close]')
    if page.locator('#form').is_visible() or page.locator('.fdot').count(): bad.append('panel does not close')
    keys = lambda s: {k: v for k, v in __import__('json').loads(s).items() if 'ui' not in k}
    if keys(before) != keys(page.evaluate('JSON.stringify(localStorage)')): bad.append('schedule changed')
    # the user's own camera angle stays when the panel opens and closes, and clearing goes back to the front view
    side = 'mmTest.camAngle()'
    page.evaluate("mmTest.form('Seated cable row', {})"); page.click('[data-f=close]'); page.wait_for_timeout(2500)
    page.click('[data-view=back]'); page.wait_for_timeout(2500); a = page.evaluate(side)
    page.click('#form-open'); page.wait_for_timeout(1200); page.click('[data-f=close]'); page.wait_for_timeout(1200)
    if abs(page.evaluate(side) - a) > 0.05: bad.append('opening the panel turns the camera')
    page.click('#form-open'); page.wait_for_timeout(300); page.click('#focus .close'); page.wait_for_timeout(2500)
    if abs(page.evaluate(side)) > 0.05: bad.append('clearing the exercise does not go back to the front view')
    page.evaluate("mmTest.form('Couch stretch', {})")
    if 'Primary' not in page.locator('#legend').inner_text(): bad.append('stretch: wrong colour legend')
    page.close()
    # button pressed while the model is still loading: opens once it is there. then narrower windows: dots stay free
    page = b.new_page(viewport={'width': 1024, 'height': 768}); page.on('pageerror', lambda e: bad.append('page error: ' + str(e)))
    page.goto((root / 'index.html').as_uri() + '#ex=Lat pulldown', wait_until='domcontentloaded', timeout=60000)
    early = page.evaluate('''() => { const l = !!document.getElementById('loading'), b = document.getElementById('form-open'); if (b && l) b.click(); return !!b && l; }''')
    page.wait_for_function('window.mmTest && !document.getElementById("loading")', timeout=60000)
    if not early: page.click('#form-open')
    print('ui pressed while loading:', early)
    page.wait_for_timeout(2500)
    if not page.locator('#form-res .fr-row').count(): bad.append('pressed while loading: panel is empty')
    for w in (1024, 1101, 1501, 821)[part - 1::parts]:
        page.set_viewport_size({'width': w, 'height': 768}); page.wait_for_timeout(300)
        page.evaluate("mmTest.form('Lat pulldown', {})"); page.wait_for_timeout(1800)
        for i in range(page.locator('.fdot').count()):
            if not page.evaluate('''i => { const e = document.querySelectorAll('.fdot')[i], r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }''', i):
                bad.append(f'{w} px wide: dot {i} is covered')
        if page.evaluate('''() => [...document.querySelectorAll('.toolbar button')].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })'''):
            bad.append(f'{w} px wide: the card covers toolbar buttons')
        if out: page.screenshot(path=str(out / f'w{w}.png'))
    page.close()
    # phone: model on top, sliders below, no sideways scrolling
    ctx = b.new_context(viewport={'width': 412, 'height': 915}, has_touch=True, is_mobile=True, device_scale_factor=2)
    ph = ctx.new_page(); ph.on('pageerror', lambda e: bad.append('phone page error: ' + str(e)))
    ready(ph, 'Lat pulldown')
    ph.locator('#form-open').scroll_into_view_if_needed(); ph.locator('#form-open').tap(); ph.wait_for_timeout(1500)
    if ph.evaluate('document.documentElement.scrollWidth > innerWidth + 1'): bad.append('phone: page scrolls sideways')
    ph.evaluate('mmTest.setForm({ grip: 4.4, lean: 0.4 })'); ph.wait_for_timeout(500)
    if out: ph.screenshot(path=str(out / 'phone.png'))
    ph.evaluate('scrollTo(0, 420)'); ph.wait_for_timeout(400)
    if ph.evaluate('document.getElementById("viewer").getBoundingClientRect().top') < -2: bad.append('phone: model scrolls away')
    if out: ph.screenshot(path=str(out / 'phone2.png'))
    b.close()
print('problems:', bad)
sys.exit(1 if bad else 0)

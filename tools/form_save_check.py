# checks saved forms ("save as my form"): shown after a reload, switch to standard, per profile, export data, remove.
# usage: python tools/form_save_check.py [out_dir]     (out_dir = also save screenshots)
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
KEY = 'muscle-map-schedule-v1'
bad = []


def check(ok, what):
    print('ok  ' if ok else 'FAIL', what)
    if not ok: bad.append(what)


def ready(page, name):
    # a real reload with an exercise selected
    page.goto('about:blank')
    page.goto((root / 'index.html').as_uri() + '#ex=' + name, wait_until='domcontentloaded', timeout=60000)
    page.wait_for_function('window.mmTest && !document.getElementById("loading")', timeout=60000)
    page.wait_for_timeout(1500)


def slide(page, k, x):
    # move a slider like a user (input event)
    page.evaluate('''([k, x]) => { const i = document.querySelector(`#form [data-p="${k}"] input`); i.value = x; i.dispatchEvent(new Event('input', { bubbles: true })); }''', [k, x])
    page.wait_for_timeout(400)


with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = b.new_page(viewport={'width': 1600, 'height': 900})
    page.on('pageerror', lambda e: bad.append('page error: ' + str(e)))
    shown = lambda: page.evaluate('mmTest.formShown()')
    grip = lambda: (shown() or {}).get('grip')
    stored = lambda: json.loads(page.evaluate(f"localStorage.getItem('{KEY}')") or '{}').get('forms')
    ready(page, 'Lat pulldown')
    check(shown() is None and not page.locator('.myform').count(), 'nothing saved: standard form')
    page.click('#form-open')
    check(page.locator('[data-f=save]').is_disabled(), 'standard form cannot be saved')
    slide(page, 'grip', 4.2)
    want = page.locator('[data-p=grip] .val').inner_text()
    page.click('[data-f=close]')
    check(shown() is None, 'closed without saving: standard form')
    page.click('#form-open'); page.wait_for_timeout(300)
    page.click('[data-f=save]')
    check('Saved' in page.locator('[data-f=save]').inner_text() and abs(stored()['Lat pulldown']['grip'] - 4.2) < 0.02, 'saved')
    if out: out.mkdir(parents=True, exist_ok=True); page.wait_for_timeout(1500); page.screenshot(path=str(out / 'saved_lab.png'))
    ready(page, 'Lat pulldown')
    check(grip() is not None and abs(grip() - 4.2) < 0.02, 'after a reload the body shows the saved form')
    check(want in page.locator('.myform').inner_text(), f'the exercise card lists it ({want})')
    check(page.locator('#panel .ex .mine').count() == 1, 'tag in the exercise list')
    if out: page.wait_for_timeout(2500); page.screenshot(path=str(out / 'saved_card.png'))
    page.click('[data-show=std]'); check(shown() is None and want not in page.locator('.myform').inner_text(), 'switch to standard, the list follows')
    page.click('[data-show=mine]'); check(grip() is not None, 'switch back to my form')
    page.click('#form-open'); page.wait_for_timeout(300)
    check(abs(grip() - 4.2) < 0.02, 'adjusting starts from the saved form')
    page.click('[data-f=reset]'); page.wait_for_timeout(300)
    check(abs(grip() - 3.2) < 1e-6 and stored(), 'reset shows the standard form and keeps the saved one')
    page.click('[data-f=mine]'); page.wait_for_timeout(300); check(abs(grip() - 4.2) < 0.02, 'back to my form')
    slide(page, 'lean', 0.4); page.click('[data-f=save]')
    check(abs(stored()['Lat pulldown']['lean'] - 0.4) < 0.02, 'updated')
    # another person has their own forms
    page.once('dialog', lambda d: d.accept('Test person'))
    page.select_option('#profile', '__new'); page.wait_for_timeout(500)
    check(abs(grip() - 3.2) < 1e-6 and not page.locator('[data-f=forget]').is_visible(), 'new profile: standard form')
    page.select_option('#profile', 'me'); page.wait_for_timeout(500)
    check(abs(grip() - 4.2) < 0.02, 'first profile: its own form again')
    # export contains the form
    with page.expect_download() as d: page.evaluate("document.getElementById('export').click()")
    check('Lat pulldown' in json.loads(Path(d.value.path()).read_text(encoding='utf-8')).get('forms', {}), 'export contains it')
    page.click('[data-f=forget]'); page.wait_for_timeout(300)
    check(not stored() and not page.locator('.mine').count(), 'removed')
    # sync: forms saved on another device (applyRemote is what runs when the account changes)
    def remote(change):
        d = page.evaluate('mmTest.localData()'); change(d); page.evaluate('d => mmTest.applyRemote(d)', d); page.wait_for_timeout(400)
    def put(g): return lambda d: d['schedules']['me'].update(forms={'Lat pulldown': {'grip': g, 'depth': 0, 'lean': 0.12, 'palm': 0}} if g else {})
    page.click('[data-f=close]'); page.click('#form-open'); page.wait_for_timeout(300)
    check(abs(grip() - 3.2) < 1e-6, 'removed form does not come back when the panel is opened again')
    remote(put(4.0)); check(abs(grip() - 4.0) < 1e-6, 'open panel without changes follows the other device')
    slide(page, 'grip', 2.6); remote(put(4.4)); check(abs(grip() - 2.6) < 0.02, 'changes being made are kept')
    page.click('[data-f=mine]'); page.wait_for_timeout(300); page.click('[data-f=close]')
    remote(put(3.8)); page.click('#form-open'); page.wait_for_timeout(300)
    check(abs(grip() - 3.8) < 1e-6, 'panel opens on the newest saved form')
    remote(lambda d: d['schedules']['me'].pop('forms')); check(stored() and abs(grip() - 3.8) < 1e-6, 'an old page version cannot wipe saved forms')
    remote(put(None)); check(not stored() and abs(grip() - 3.2) < 1e-6, 'removed on the other device')
    remote(put(3.8)); page.click('[data-f=close]'); page.click('[data-show=std]')
    page.select_option('#profile', label='Test person'); page.wait_for_timeout(300)
    page.select_option('#profile', 'me'); page.wait_for_timeout(300)
    check(grip() is not None, 'standard view ends when the profile changes')
    page.select_option('#profile', label='Test person'); page.click('#form-open'); page.wait_for_timeout(300); slide(page, 'grip', 2.2)
    def drop(d): d['profiles'] = [x for x in d['profiles'] if x['id'] == 'me']
    remote(drop); check(abs(grip() - 3.8) < 1e-6, 'active profile deleted elsewhere: values of the remaining profile')
    # broken stored values do not break the page
    page.evaluate(f"localStorage.setItem('{KEY}', JSON.stringify({{ workouts: [], target: null, forms: {{ 'Lat pulldown': {{ grip: 99, lean: 'x' }}, Nonsense: 1, 'Face pull': null }} }}))")
    ready(page, 'Lat pulldown')
    check(abs(grip() - 4.6) < 1e-6, 'broken stored values are limited to the slider range')
    b.close()
print('problems:', bad)
sys.exit(1 if bad else 0)

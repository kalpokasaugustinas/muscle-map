# checks the "adjust form" estimate (form.js): no broken numbers over every slider range, limbs stay attached to
# where the pose wants them, and the direction of change agrees with what studies found.
# usage: python tools/form_check.py [1/2 | 2/2] [-v]      (1/2 = numbers and smoothness, 2/2 = texts and studies, run both
# at the same time to save time. -v also prints the tables, -v pulldown row = only these exercises)
import itertools
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

one, two = ('2/2' not in sys.argv, '1/2' not in sys.argv)
sys.argv = [a for a in sys.argv if a not in ('1/2', '2/2')]
root = Path(__file__).resolve().parent.parent
# exercise, changed values, muscle, expected direction (+1 more, -1 less, 0 = within 15 %), source
STUDIES = [
    ('Incline barbell bench press', {'bench': 0.17}, 'pec', 1, 'flatter: more lower chest (rodriguez-ridao 2020)'),
    ('Incline barbell bench press', {'bench': 0.17}, 'delt_front', -1, 'flatter: less front delt (rodriguez-ridao 2020)'),
    ('Incline barbell bench press', {'bench': 1.0}, 'delt_front', 1, 'steeper: more front delt (rodriguez-ridao 2020)'),
    ('Incline barbell bench press', {'bench': 1.0}, 'pec', -1, 'steeper: less lower chest (rodriguez-ridao 2020)'),
    ('Incline barbell bench press', {'grip': 1.9}, 'triceps', 1, 'narrow grip: more triceps (cited in pmc5504579)'),
    ('Incline barbell bench press', {'grip': 3.8}, 'triceps', -1, 'wide grip: less triceps (cited in pmc5504579)'),
    ('Lat pulldown', {'grip': 4.4}, 'lats', 0, 'grip width barely changes the lats (lusk 2010)'),
    ('Lat pulldown', {'grip': 2.0}, 'lats', 0, 'grip width barely changes the lats (lusk 2010)'),
    ('Leg extension', {'lean': 0.7}, 'quads_rf', 1, 'leaning back: more rectus femoris (larsen 2025)'),
    ('Leg extension', {'lean': 0.7}, 'quads_vl', 0, 'leaning back: outer quad about the same (larsen 2025)'),
    ('Glute bridge', {'feet': 4.0}, 'hamstrings', -1, 'feet closer: less hamstrings (lehecka 2017)'),
    ('Glute bridge', {'feet': 6.6}, 'hamstrings', 1, 'feet further: more hamstrings (lehecka 2017)'),
    ('Glute bridge', {'feet': 4.0}, 'glute_max', 1, 'feet closer: more glutes (simulation study; about the same in emg, lehecka 2017)'),
]
# plain mechanics (shorter levers = less work), not studies: exercise, changed values, muscle or joint, direction
MECHANICS = [
    ('Lying leg raise', {'low': 1.0}, 'hip_flexors', -1), ('Lying leg raise', {'low': 1.0}, 'abs', -1),
    ('Lying leg raise', {'knee': 1.4}, 'hip_flexors', -1), ('Lying leg raise', {'knee': 1.4}, 'Lower back', -1),
    ('Side plank hip lifts (side crunch)', {'elbow': 1.6}, 'Shoulder', 1),
    ('Kneeling lean-back quad stretch', {'lean': 0.5}, 'quads_rf', 1), ('Kneeling lean-back quad stretch', {'lift': 1.4}, 'hip_flexors', 1),
    ('Kneeling lean-back quad stretch', {'tuck': 0.35}, 'hip_flexors', 1), ('Kneeling lean-back quad stretch', {'tuck': -0.35}, 'hip_flexors', -1),
    ('Kneeling lean-back quad stretch', {'lift': 1.4}, 'quads_vl', -1),
]

# biggest joint movement between neighbouring slider values (1/24 of the range), with the other sliders at standard,
# lowest and highest: an arm that flips to another solution shows up as a jump
SMOOTH = '''() => { const out = [], d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const s of mmTest.formSpecs()) for (const q of s.params) for (const e of ['def', 'min', 'max']) {
    if (q.min === 0 && q.max === 1 && q.k === 'palm') continue;
    const base = Object.fromEntries(s.params.map(p => [p.k, p[e]])); let top = 0, at = '', prev = null;
    for (let i = 0; i <= 24; i++) {
      const v = { ...base, [q.k]: q.min + (q.max - q.min) * i / 24 }, row = [];
      for (let k = 0; k <= 16; k++) row.push(mmTest.formJoints(s.name, v, k / 32));
      if (prev) row.forEach((r, k) => { for (const j of [0, 1]) for (const n of ['E', 'G', 'K', 'A']) {
        const x = d(r[j][n], prev[k][j][n]); if (x > top) { top = x; at = `${n}${j} at ${v[q.k].toFixed(2)}, phase ${k / 32}`; } } });
      prev = row;
    }
    out.push([s.name, `${q.k} (others ${e})`, top, at]);
  } return out; }'''

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = browser.new_page(viewport={'width': 1300, 'height': 820})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root / 'index.html').as_uri(), wait_until='domcontentloaded', timeout=60000)
    page.wait_for_function('window.mmTest && !document.getElementById("loading")', timeout=60000)
    bad = 0
    # half of the shoulder width of the visible body, before anything moves
    skin = max(b[2] for b in page.evaluate("mmTest.names('deltoid muscle')"))
    for spec in page.evaluate('mmTest.formSpecs()') if one else []:
        name = spec['name']
        # every value at both ends, alone and all together
        tries = [{}] + [{q['k']: q[e]} for q in spec['params'] for e in ('min', 'max')]
        tries += [{q['k']: q[e] for q in spec['params']} for e in ('min', 'max')]
        for v in tries:
            r = page.evaluate('([n, v]) => mmTest.form(n, v)', [name, v])['res']
            vals = [*r['load'].values(), *r['long'].values(), *r['joints'].values()]
            if any(x is None or x != x or x < 0 or x > 500 for x in vals) or any(x > 1.5 for x in r['load'].values()):
                bad += 1; print('BAD numbers', name, v, {k: x for k, x in r['load'].items() if x is None or x > 1.5})
        if '-v' in sys.argv and (len(sys.argv) < 3 or any(a.lower() in name.lower() for a in sys.argv[2:])):
            r = page.evaluate('n => mmTest.form(n, {})', name)['std']
            top = sorted(((x, k) for k, x in r['load'].items() if x), reverse=True)[:9]
            print(f'{name}: ' + ', '.join(f'{k} {x * 100:.0f}' for x, k in top), '| joints', {k: round(x) for k, x in r['joints'].items()})
            for q in spec['params']:
                for e in ('min', 'max'):
                    x = page.evaluate('([n, v]) => mmTest.form(n, v)', [name, {q['k']: q[e]}])
                    d = {k: round((x['res']['load'][k] / max(a, 1e-4) - 1) * 100) for k, a in x['std']['load'].items() if a > 0.02}
                    l = {k: round((x['res']['long'][k] / a - 1) * 100) for k, a in x['std']['long'].items()}
                    print(f"   {q['k']} {e}: ", {k: a for k, a in d.items() if abs(a) > 4}, 'length', {k: a for k, a in l.items() if abs(a) > 5},
                          'joints', {k: round((x['res']['joints'][k] / max(a, 1) - 1) * 100) for k, a in x['std']['joints'].items()})
    for name, what, top, at in page.evaluate(SMOOTH) if one else []:
        if top > 1.2: bad += 1; print(f'BAD jump {top * 10:.0f} cm', name, what, at)
    # texts: complete, no absolute sizes, and equal to what the visible (skinned) body shows
    if not two: STUDIES = []
    for spec in page.evaluate('mmTest.formSpecs()') if two else []:
        for q in spec['params']:
            for x in (q['min'], q['def'], q['max']):
                for k, t in page.evaluate('([n, v]) => mmTest.formTexts(n, v)', [spec['name'], {q['k']: x}]).items():
                    if not t[0] or any(re.search(r'NaN|undefined|null|\bcm\b|-\d', s) for s in t): bad += 1; print('BAD text', spec['name'], k, t)
    body = page.evaluate('mmTest.bodySizes()')
    if abs(2 * skin / body['shoulder'] - 1) > 0.02: bad += 1; print('BAD shoulder width', skin, body)
    for name, axis, k, xs in (('Incline barbell bench press', 4, 'grip', (1.8, 2.75, 3.9)), ('Lat pulldown', 0, 'grip', (2.0, 3.2, 4.6)),
                              ('Seated cable row', 0, 'grip', (1.6, 3.2)), ('Face pull', 0, 'apart', (1.0, 2.1, 2.5))) if two else ():
        for x in xs:
            said = float(page.evaluate('([n, v, k]) => { const t = mmTest.formTexts(n, v)[k][0]; mmTest.setForm(v); return t; }', [name, {k: x}, k]).split('×')[0])
            # middle of the hand bones (index to little finger) of each side in the drawn body
            mid = [sum(b[axis:axis + 2]) / 2 for b in (page.evaluate('([n, r]) => mmTest.box(n, 0.5, r)', [name, rf'^(second|third|fourth|fifth) metacarpal bone\.{s}$']) for s in 'lr')]
            seen = abs(mid[0] - mid[1]) / (2 * skin)
            ok = abs(seen - said) < 0.08; bad += not ok
            print('ok  ' if ok else 'FAIL', f'{name} {k} {x}: text {said:.2f}, drawn body {seen:.2f} shoulder widths')
    for name, k, side, ph, xs in (('Lying leg curl', 'depth', 1, 0.5, (1.0, 1.85, 2.2)), ('Leg extension', 'start', 0, 0, (1.0, 1.55, 2.0)), ('Dead bug', 'knee', 1, 0.25, (0.6, 1.57)), ('Bird dog', 'reach', 1, 0.25, (0.6, 0.8)), ('Lying leg raise', 'knee', 1, 0, (0.6, 1.4))) if two else ():
        for x in xs:
            said = int(re.search(r'(\d+)°', page.evaluate('([n, v, k]) => { const t = mmTest.formTexts(n, v)[k][0]; mmTest.setForm(v); return t; }', [name, {k: x}, k]))[1])
            seen = page.evaluate('([n, ph]) => mmTest.joints(n, ph)', [name, ph])[side]['knee']
            ok = abs(seen - said) < 2; bad += not ok
            print('ok  ' if ok else 'FAIL', f'{name} {k} {x}: text {said}°, drawn body {seen}° knee bend')
    for name, v, m, want, why in STUDIES:
        x = page.evaluate('([n, v]) => mmTest.form(n, v)', [name, v])
        a, b = x['std']['load'].get(m, 0), x['res']['load'].get(m, 0)
        d = b / max(a, 1e-4) - 1
        ok = abs(d) <= 0.15 if want == 0 else d * want > 0.03
        bad += not ok
        print('ok  ' if ok else 'FAIL', f'{name} {v} {m}: {a * 100:.1f} -> {b * 100:.1f} ({d * 100:+.0f}%)  {why}')
    for name, v, m, want in MECHANICS if two else ():
        x = page.evaluate('([n, v]) => mmTest.form(n, v)', [name, v])
        part = 'joints' if m[0].isupper() else 'long' if 'stretch' in name else 'load'
        a, b = x['std'][part].get(m, 0), x['res'][part].get(m, 0)
        ok = (b - a) * want > 0.02 * a; bad += not ok
        print('ok  ' if ok else 'FAIL', f'{name} {v} {m} ({part}): {a:.3f} -> {b:.3f}  mechanics')
    # hands (and the hip lift's feet) that stand on the floor do not slide, whatever the sliders say
    for name, js, keys in (('Lying leg raise', (0, 1), 'W'), ('Side plank hip lifts (side crunch)', (1,), 'WA'), ('Kneeling lean-back quad stretch', (0, 1), 'WKA')) if two else ():
        ps = next(s['params'] for s in page.evaluate('mmTest.formSpecs()') if s['name'] == name)
        # every combination of lowest, standard and highest
        for c in itertools.product(('min', 'def', 'max'), repeat=len(ps)):
            v = {q['k']: q[e] for q, e in zip(ps, c)}
            fr = [page.evaluate('([n, v, h]) => mmTest.formJoints(n, v, h)', [name, v, h / 8]) for h in range(5)]
            top = max(sum((r[j][k][i] - fr[0][j][k][i]) ** 2 for i in range(3)) ** 0.5 for r in fr for j in js for k in keys)
            low = min(r[j][k][1] for r in fr for j in (0, 1) for k in 'EWHKA')
            if top > 0.45 or low < 0.2: bad += 1; print(f'FAIL {name} {v}: slides {top:.2f}, lowest joint {low:.2f}')
    print('page errors:', errors, '| problems:', bad + len(errors))
    browser.close()
    sys.exit(1 if bad or errors else 0)

import json

hi = {x['id']: x for x in json.load(open('/tmp/highend.json'))}
for g in ['HE0000000013', 'HE0000000056', 'HE0000000028', 'HE0000000072']:
    x = hi.get(g, {})
    print(g, '|', x.get('brand'), '|', x.get('name_vi') or x.get('name'), '|', x.get('url'))

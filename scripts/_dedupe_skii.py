import json
import subprocess
import time
import urllib.request

PROJECT = 'tavyorder'
tok = subprocess.check_output(['python3', '/Users/tan/tavy-korea/scripts/adc_token.py'], text=True).strip()
base = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/products/'


def get(g):
    return json.load(urllib.request.urlopen(urllib.request.Request(base + g, headers={'Authorization': 'Bearer ' + tok})))


for g in ['HE0000000013', 'HE0000000056']:
    f = get(g)['fields']
    print(g, f.get('status', {}).get('stringValue'), f.get('isPublished', {}).get('booleanValue'), f.get('name', {}).get('stringValue', '')[:50])

# archive HE56 (trùng SKU với HE13)
doc = get('HE0000000056')
fields = doc['fields']
fields['status'] = {'stringValue': 'archived'}
fields['isPublished'] = {'booleanValue': False}
fields['isAvailable'] = {'booleanValue': False}
fields['archivedAt'] = {'stringValue': time.strftime('%Y-%m-%dT%H:%M:%S.000Z')}
fields['archivedReason'] = {'stringValue': 'duplicate_sku_of_HE0000000013'}
urllib.request.urlopen(urllib.request.Request(base + 'HE0000000056', data=json.dumps({'fields': fields}).encode(),
                                             method='PATCH', headers={'Authorization': 'Bearer ' + tok,
                                                                      'Content-Type': 'application/json'}), timeout=60).read()
print('archived HE0000000056')

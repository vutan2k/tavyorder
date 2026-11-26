import json
import subprocess
import urllib.request

rev = json.load(open('/tmp/oy_reviews.json'))
u = rev['A000000255859'][0]
try:
    print('review img', urllib.request.urlopen(u, timeout=20).status, u[-45:])
except Exception as e:
    print('ERR', e)

tok = subprocess.check_output(['python3', '/Users/tan/tavy-korea/scripts/adc_token.py'], text=True).strip()
d = json.load(urllib.request.urlopen(urllib.request.Request(
    'https://firestore.googleapis.com/v1/projects/tavyorder/databases/(default)/documents/products/A000000255859',
    headers={'Authorization': 'Bearer ' + tok})))['fields']
print('photoReviews', len(d['photoReviews']['arrayValue']['values']), 'img', d['productImage']['stringValue'])

import fs from 'fs';
import {GoogleAuth} from 'google-auth-library';
const sa=JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json','utf8'));
const auth=new GoogleAuth({credentials:sa, scopes:['https://www.googleapis.com/auth/cloud-platform']});
const t=(await (await auth.getClient()).getAccessToken()).token;
const H={Authorization:'Bearer '+t};
const b=await fetch('https://storage.googleapis.com/storage/v1/b?project=tavyorder',{headers:H});
const bj=await b.json();
console.log('buckets',b.status,(bj.items||[]).map(x=>x.name).join(', '), bj.error?.message||'');
for(const name of (bj.items||[]).map(x=>x.name)){
  const r=await fetch(`https://storage.googleapis.com/storage/v1/b/${name}/o?prefix=orders/&maxResults=10&fields=items(name,size,updated)`,{headers:H});
  const j=await r.json();
  console.log(name,'orders objects',(j.items||[]).length, j.error?.message||'');
}

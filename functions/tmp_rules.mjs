import fs from 'fs';
import {GoogleAuth} from 'google-auth-library';
const sa=JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json','utf8'));
const auth=new GoogleAuth({credentials:sa, scopes:['https://www.googleapis.com/auth/cloud-platform']});
const t=(await (await auth.getClient()).getAccessToken()).token;
const H={Authorization:'Bearer '+t};
const ls=await fetch('https://storage.googleapis.com/storage/v1/b/tavyorder.firebasestorage.app/o?prefix=orders/&maxResults=50&fields=items(name,size,updated)',{headers:H});
const lj=await ls.json();
console.log('STORAGE',ls.status,'objects',(lj.items||[]).length);
for(const it of (lj.items||[]).slice(-12)) console.log(' ',it.updated.slice(0,19),Math.round(it.size/1024)+'KB',it.name);
const rl=await fetch('https://firebaserules.googleapis.com/v1/projects/tavyorder/releases',{headers:H});
const rj=await rl.json();
console.log('RELEASES',rl.status,(rj.releases||[]).map(r=>r.name.split('/').pop()+'->'+r.rulesetName.split('/').pop()).join(', '));
for(const rel of (rj.releases||[])){
  const rn=rel.rulesetName.split('/').pop();
  const rs=await fetch('https://firebaserules.googleapis.com/v1/projects/tavyorder/rulesets/'+rn,{headers:H});
  const rso=await rs.json();
  const src=(rso.source?.files||[]).map(f=>f.content).join('\n').slice(0,600);
  console.log('\n---',rel.name.split('/').pop(),'---\n',src);
}

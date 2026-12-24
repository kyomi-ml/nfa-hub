import fs from 'node:fs';
let s=''; for(const f of fs.readdirSync('web/src').filter(f=>/\.(jsx|js)$/.test(f))) s+=fs.readFileSync('web/src/'+f,'utf8')+'\n';
let m=s.match(/[А-Яа-яЁё][^<>{}'\"\n]*/g)||[];
let u=[...new Set(m.map(x=>x.trim()).filter(x=>x.length>=2&&/[А-Яа-яЁё]/.test(x)))];
console.log('strings',u.length);
async function tr(batch){ const q=batch.join('\n'); const u='https://translate.googleapis.com/translate_a/single?client=gtx&sl=ru&tl=en&dt=t&q='+encodeURIComponent(q); for(let k=0;k<3;k++){ try{ const j=await (await fetch(u)).json(); const arr=(j[0]||[]).map(x=>x[0]).join(''); const parts=arr.split('\n'); if(parts.length===batch.length) return parts.map(x=>x.trim()); console.log('bad split',parts.length,batch.length); return null; }catch(e){ await new Promise(r=>setTimeout(r,500)); } } return null; }
let dict={}; let i=0; while(i<u.length){ let batch=[]; let len=0; while(i<u.length&&batch.length<40&&len<2500){ batch.push(u[i]); len+=u[i].length+1; i++; } let out=await tr(batch); if(!out){ console.log('failed batch',i); continue; } for(let k=0;k<batch.length;k++){ dict[batch[k]]=out[k]||batch[k]; } await new Promise(r=>setTimeout(r,100)); }
console.log('translated',Object.keys(dict).length); console.log(JSON.stringify(Object.entries(dict).slice(0,15)));
fs.writeFileSync('web/src/i18n-dict.json', JSON.stringify(dict,null,0));

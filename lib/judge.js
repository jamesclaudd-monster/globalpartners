import {cases,answer} from './challenge.js';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const b64=s=>Buffer.from(s).toString('base64');
const decode=s=>s?Buffer.from(s,'base64').toString('utf8'):'';
// A private, resource-limited judge is mandatory. Never execute participant code on this host.
export async function grade(code,hidden){
 const url=process.env.JUDGE_URL?.replace(/\/$/,'');if(!url||!url.startsWith('https://'))throw new Error('Configure a private HTTPS judge first.');
 const deadline=Date.now()+85000;
 const headers={'Content-Type':'application/json'};if(process.env.JUDGE_TOKEN)headers[process.env.JUDGE_TOKEN_HEADER||'X-Auth-Token']=process.env.JUDGE_TOKEN;
 const request=async(path,opts={})=>{const remaining=deadline-Date.now();if(remaining<=0)throw new Error('Judge timeout');const res=await fetch(url+path,{...opts,headers,signal:AbortSignal.timeout(Math.min(12000,remaining)),cache:'no-store',redirect:'error'});if(!res.ok)throw new Error(`Judge unavailable (${res.status})`);return res.json();};
 const inputs=cases(hidden);let passed=0,ms=0;const messages=[];
 // Advisory static screen only; isolation and resource caps are essential.
 if(/\b(?:sleep|subprocess|socket)\b|\bwhile\s*\(?\s*(?:1|True)\s*\)?\s*:/.test(code))return {passed:0,total:inputs.length,runtime_ms:null,output:'Flagged for review: prohibited delay, infinite-loop pattern or restricted module. Rewrite without it. Static checks may flag comments or benign code.'};
 const jobs=await Promise.all(inputs.map(async input=>{
 const created=await request('/submissions?base64_encoded=true&wait=false',{method:'POST',body:JSON.stringify({language_id:Number(process.env.JUDGE_LANGUAGE_ID||71),source_code:b64(code),stdin:b64(JSON.stringify(input)+'\n'),cpu_time_limit:2,wall_time_limit:5,memory_limit:128000,enable_network:false,max_file_size:128})});
 if(!created.token||typeof created.token!=='string')throw new Error('Judge did not return a token');
 let result;for(let i=0;i<18;i++){result=await request(`/submissions/${encodeURIComponent(created.token)}?base64_encoded=true&fields=status,stdout,stderr,compile_output,time`);if(result.status?.id>2)break;await pause(650);}if(!result||result.status?.id<=2)throw new Error('Judge timeout');
 const stdout=decode(result.stdout).trim(),ok=result.status?.id===3&&stdout===answer(input);
 return {ok,time:Number(result.time),output:[stdout,decode(result.stderr),decode(result.compile_output)].filter(Boolean).join('\n').slice(0,3000),status:result.status?.description||'Unknown'};
 }));
 for(const [i,r] of jobs.entries()){if(r.ok)passed++;if(Number.isFinite(r.time))ms+=Math.round(r.time*1000);messages.push(`Case ${i+1}: ${r.ok?'PASS':'FAIL'}${hidden?'':` — ${r.status}\n${r.output}`}`);}
 return {passed,total:inputs.length,runtime_ms:ms,output:messages.join('\n')};
}

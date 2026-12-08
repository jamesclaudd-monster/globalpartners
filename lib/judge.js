// Execute only in the external sandbox. Never execute submitted code on the app host.
export async function grade(code,input='') {
 const token=process.env.JUDGE_TOKEN?.trim();
 if(!token||token.startsWith('YOUR_')) throw new Error('OnlineCompiler API key missing');
 const response=await fetch('https://api.onlinecompiler.io/api/run-code-sync/',{
  method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},
  body:JSON.stringify({compiler:process.env.JUDGE_COMPILER||'python-3.14',code,input,time_limit:20,memory_limit:512}),
  signal:AbortSignal.timeout(55000),cache:'no-store',redirect:'error'
 });
 if(!response.ok) throw new Error(`OnlineCompiler HTTP ${response.status}`);
 const r=await response.json();
 if(typeof r.output!=='string'||typeof r.error!=='string'||typeof r.status!=='string'||!Number.isInteger(r.exit_code)) throw new Error('Invalid execution response');
 const metric=(v,scale=1)=>{if(v==null||v==='')return null;const n=Number(v)*scale;return Number.isFinite(n)&&n>=0&&n<=2147483647?Math.round(n):null;};
 return {status:r.status==='success'&&r.exit_code===0?'complete':'failed',exit_code:r.exit_code,runtime_ms:metric(r.time,1000),memory_kb:metric(r.memory),output:[r.output,r.error].filter(Boolean).join('\n').slice(0,65000)+(r.truncated?'\n[Output truncated]':'')};
}

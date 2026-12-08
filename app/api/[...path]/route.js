import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {q,tx,limit} from '../../../lib/db.js';
import {token,digest,otp,otpHash,hashPassword,verifyPassword,validWallet,validId} from '../../../lib/security.js';
import {sendMail,sendVerification} from '../../../lib/mail.js';
import {description,starter,scoreReview} from '../../../lib/challenge.js';
import {grade} from '../../../lib/judge.js';
export const runtime='nodejs';export const dynamic='force-dynamic';
const reply=(data,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
function fail(message,status=400){const e=new Error(message);e.status=status;throw e;}
function str(v,n){return typeof v==='string'&&v.length<=n?v:'';}
const one=async(sql,args)=> (await q(sql,args)).rows[0];
const emailOK=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
async function user(req){const t=req.cookies.get('gp_session')?.value;if(!t)return null;return one('SELECT u.id,u.username,u.email FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.verified',[digest(t)]);}
async function verification(u){const code=otp();await q(`INSERT INTO verification_codes(user_id,code_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0,sent_at=now()`,[u.id,otpHash(u.id,code)]);await sendVerification(u.email,code);}
const activeSQL='starts_at<=now() AND ends_at>now()';
const isAdmin=u=>!!u&&String(process.env.ADMIN_USER_IDS||'').split(',').map(s=>s.trim()).includes(u.id);
const ranksSQL=`SELECT u.username,e.user_id,b.final_score,b.runtime_ms,b.memory_kb,b.created_at,b.code,e.publish_consent FROM entries e JOIN users u ON u.id=e.user_id LEFT JOIN LATERAL (SELECT final_score,runtime_ms,memory_kb,created_at,code FROM submissions WHERE contest_id=e.contest_id AND user_id=e.user_id AND kind='submit' AND evaluation_mode='open' AND status='complete' AND reviewed_at IS NOT NULL ORDER BY final_score DESC,created_at ASC,id ASC LIMIT 1) b ON true WHERE e.contest_id=$1 ORDER BY b.final_score DESC NULLS LAST,b.created_at ASC NULLS LAST,e.joined_at ASC,u.username ASC`;
async function adminDispatch(path,post,b,u){
 if(!isAdmin(u))fail('Administrator access required.',403);
 if(path==='admin/contests'&&!post){const {rows}=await q('SELECT * FROM contests ORDER BY starts_at DESC LIMIT 100');return reply({contests:rows});}
 const [,group,id,action]=path.split('/');if(group!=='contests'||!validId(id))fail('Not found.',404);
 if(!action&&!post){const contest=await one('SELECT * FROM contests WHERE id=$1',[id]);if(!contest)fail('Contest not found.',404);const {rows}=await q(`SELECT s.id,s.code,s.runtime_ms,s.memory_kb,s.exit_code,s.output,s.status,s.created_at,s.review_accuracy,s.review_speed,s.review_memory,s.review_quality,s.review_notes,s.final_score,u.username FROM submissions s JOIN users u ON u.id=s.user_id WHERE s.contest_id=$1 AND s.kind='submit' AND s.evaluation_mode='open' ORDER BY s.created_at DESC`,[id]);return reply({contest:{...contest,requirements:contest.requirements??description,starter_code:contest.starter_code??starter},submissions:rows});}
 if(!post)fail('Not found.',404);
 return tx(async c=>{
  const {rows:[contest]}=await c.query('SELECT *,starts_at>now() editable,ends_at<=now() ended FROM contests WHERE id=$1 FOR UPDATE',[id]);if(!contest)fail('Contest not found.',404);if(contest.finalized_at)fail('Results are final.',409);
  if(action==='configure'){
   if(!contest.editable)fail('Requirements cannot change once a contest begins.',409);
   const requirements=str(b.requirements,20000).trim(),title=str(b.title,200).trim();
   if(!requirements||!title||typeof b.starter_code!=='string'||b.starter_code.length>20000||typeof b.benchmark_input!=='string'||b.benchmark_input.length>20000)fail('Invalid contest configuration.');
   await c.query('UPDATE contests SET title=$2,requirements=$3,starter_code=$4,benchmark_input=$5 WHERE id=$1',[id,title,requirements,b.starter_code,b.benchmark_input]);return reply({ok:true});
  }
  if(action==='review'){
   if(!validId(b.submission_id)||typeof b.notes!=='string'||b.notes.length>4000)fail('Invalid review.');
   let score;try{score=scoreReview(b);}catch(e){fail(e.message);}
   const r=await c.query(`UPDATE submissions SET review_accuracy=$3,review_speed=$4,review_memory=$5,review_quality=$6,review_notes=$7,final_score=$8,reviewed_at=now(),reviewed_by=$9 WHERE id=$1 AND contest_id=$2 AND evaluation_mode='open' AND kind='submit' AND status='complete'`,[b.submission_id,id,b.accuracy,b.speed,b.memory,b.quality,b.notes,score,u.id]);if(!r.rowCount)fail('Only completed submissions can be reviewed.',409);return reply({score});
  }
  if(action==='finalize'){
   if(!contest.ended)fail('Wait until the contest ends.',409);
   const {rows:[pending]}=await c.query(`SELECT 1 FROM submissions WHERE contest_id=$1 AND evaluation_mode='open' AND kind='submit' AND status='pending' AND created_at>now()-interval '3 minutes' LIMIT 1`,[id]);if(pending)fail('An execution is still pending.',409);
   await c.query(`UPDATE submissions SET status='failed',output='Execution interrupted; source code retained.' WHERE contest_id=$1 AND evaluation_mode='open' AND status='pending'`,[id]);
   const {rows:[unreviewed]}=await c.query(`SELECT 1 FROM submissions WHERE contest_id=$1 AND evaluation_mode='open' AND kind='submit' AND status='complete' AND reviewed_at IS NULL LIMIT 1`,[id]);if(unreviewed)fail('Review all completed submissions before finalizing.',409);
   await c.query('UPDATE contests SET finalized_at=now() WHERE id=$1',[id]);return reply({ok:true});
  }
  fail('Not found.',404);
 });
}
async function dispatch(req,path){
 const post=req.method==='POST';let b={};
 if(post){const origin=process.env.APP_ORIGIN||'http://localhost:3000';if(req.headers.get('origin')!==origin)fail('Invalid request origin.',403);if(!req.headers.get('content-type')?.includes('application/json'))fail('JSON required.',415);const raw=await req.text();if(raw.length>80000)fail('Request too large.',413);try{b=JSON.parse(raw);}catch{fail('Invalid JSON.');}if(!b||typeof b!=='object'||Array.isArray(b))fail('Invalid request.');}
 const ip=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim().slice(0,100); // configure trusted proxy before public use
 if(path==='signup'&&post){const username=str(b.username,32).trim(),email=str(b.email,254).trim().toLowerCase(),password=str(b.password,128);if(!/^[a-zA-Z0-9_]{3,32}$/.test(username)||!emailOK(email)||password.length<10)fail('Use a 3–32 character username, a valid email and a password of 10+ characters.');await limit('signup-ip:'+ip,10,3600);await limit('signup-email:'+digest(email),3,3600);const id=randomUUID();try{await q('INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,$4)',[id,username,email,await hashPassword(password)]);}catch(e){if(e.code==='23505')fail('Username or email unavailable. Try signing in or resending verification.',409);throw e;}try{await verification({id,email});}catch(e){console.error('Verification delivery failed',e.code||e.message);return reply({message:'Account created, but email delivery failed. Use Resend after SMTP is configured.',delivery:false},202);}return reply({message:'Check your email for the verification code.',delivery:true},201);}
 if(path==='resend'&&post){const email=str(b.email,254).trim().toLowerCase();if(!emailOK(email))fail('Enter a valid email.');await limit('resend-ip:'+ip,10,3600);await limit('resend-email:'+digest(email),3,600);const u=await one('SELECT id,email FROM users WHERE lower(email)=$1 AND NOT verified',[email]);if(u)try{await verification(u);}catch(e){console.error('Resend failed',e.code||e.message);fail('Email service is unavailable. Try again later.',503);}return reply({message:'If this email has an unverified account, a code was sent.'});}
 if(path==='verify'&&post){const email=str(b.email,254).trim().toLowerCase(),code=str(b.code,6);if(!emailOK(email)||!/^\d{6}$/.test(code))fail('Enter your email and six-digit code.');await limit('verify-ip:'+ip,30,600);await limit('verify-email:'+digest(email),12,600);const result=await tx(async c=>{const {rows:[r]}=await c.query('SELECT v.*,u.verified FROM verification_codes v JOIN users u ON v.user_id=u.id WHERE lower(u.email)=$1 FOR UPDATE OF v',[email]);if(!r||r.verified||r.attempts>=5||new Date(r.expires_at)<=new Date())return false;if(otpHash(r.user_id,code)!==r.code_hash){await c.query('UPDATE verification_codes SET attempts=attempts+1 WHERE user_id=$1',[r.user_id]);return false;}await c.query('UPDATE users SET verified=true WHERE id=$1',[r.user_id]);await c.query('DELETE FROM verification_codes WHERE user_id=$1',[r.user_id]);return true;});if(!result)fail('Invalid or expired code. Request another code.');return reply({message:'Email verified. You can sign in.'});}
 if(path==='signin'&&post){const username=str(b.username,32).trim().toLowerCase(),password=str(b.password,128);await limit('login-ip:'+ip,40,600);await limit('login-user:'+digest(username),8,600);const u=await one('SELECT * FROM users WHERE lower(username)=$1',[username]);if(!u||!await verifyPassword(password,u.password_hash))fail('Invalid username or password.',401);if(!u.verified)fail('Verify your email first.',403);const t=token();await q("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[digest(t),u.id]);const r=reply({user:{id:u.id,username:u.username,email:u.email,admin:isAdmin(u)}});r.cookies.set('gp_session',t,{httpOnly:true,secure:(process.env.APP_ORIGIN||'').startsWith('https:'),sameSite:'lax',path:'/',maxAge:604800});return r;}
 if(path==='signout'&&post){const t=req.cookies.get('gp_session')?.value;if(t)await q('DELETE FROM sessions WHERE token_hash=$1',[digest(t)]);const r=reply({ok:true});r.cookies.delete('gp_session');return r;}
 const u=await user(req);if(path==='me'&&!post)return reply({user:u?{...u,admin:isAdmin(u)}:null});if(!u)fail('Sign in first.',401);
 if(path.startsWith('admin/'))return adminDispatch(path,post,b,u);
 if(path==='contests'&&!post){const {rows}=await q(`SELECT c.*,EXISTS(SELECT 1 FROM entries WHERE contest_id=c.id AND user_id=$1) joined FROM contests c ORDER BY c.starts_at DESC LIMIT 100`,[u.id]);return reply({contests:rows,now:new Date().toISOString()});}
 if(path==='support'&&post){const subject=str(b.subject,120).trim(),message=str(b.message,4000).trim();if(!subject||!message)fail('Enter a subject and message.');await limit('support:'+u.id,5,3600);const id=randomUUID();await q('INSERT INTO support_messages(id,user_id,subject,message) VALUES($1,$2,$3,$4)',[id,u.id,subject,message]);try{await sendMail({to:process.env.SUPPORT_TO||'contact@globalpartners.business',subject:`GlobalPartners support: ${subject}`,text:`From ${u.username} (${u.email})\n\n${message}`,replyTo:u.email});await q('UPDATE support_messages SET sent_at=now() WHERE id=$1',[id]);}catch(e){console.error('Support email failed',e.code||e.message);return reply({message:'Your message was saved, but email delivery failed. Contact support directly.',sent:false},202);}return reply({message:'Support message sent.',sent:true});}
 const [group,id,action]=path.split('/');if(group!=='contests'||!validId(id))fail('Not found.',404);const contest=await one('SELECT *,starts_at<=now() AND ends_at>now() active, ends_at<=now() ended FROM contests WHERE id=$1',[id]);if(!contest)fail('Contest not found.',404);
 let entry=await one('SELECT wallet,code,revision,publish_consent FROM entries WHERE contest_id=$1 AND user_id=$2',[id,u.id]);
 if(action==='join'&&post){if(entry)return reply({resumed:true});const wallet=str(b.wallet,42).trim();if(!validWallet(wallet))fail('Enter a valid 0x address (40 hexadecimal characters). Never provide a private key.');if(b.consent!==true)fail('Agree to publication of winning code to join.');const result=await q(`INSERT INTO entries(contest_id,user_id,wallet,code,publish_consent) SELECT id,$2,$3,$4,true FROM contests WHERE id=$1 AND ${activeSQL} ON CONFLICT DO NOTHING`,[id,u.id,wallet,contest.starter_code??starter]);if(!result.rowCount)fail('Contest is not open, or you already joined.',409);return reply({resumed:false},201);}
 if(!entry)fail('Join this contest first.',403);
 if(!action&&!post){const {rows}=await q(ranksSQL,[id]);const finalized=!!contest.finalized_at;const winner=finalized&&Number(rows[0]?.final_score)>0?{username:rows[0].username,code:rows[0].publish_consent?rows[0].code:null,score:rows[0].final_score}:null;const last=await one(`SELECT runtime_ms,memory_kb,exit_code,output,status,kind,final_score FROM submissions WHERE contest_id=$1 AND user_id=$2 AND evaluation_mode='open' AND kind='submit' ORDER BY created_at DESC LIMIT 1`,[id,u.id]);return reply({contest,entry,description:contest.requirements??description,leaderboard:rows.map(r=>({username:r.username,score:r.final_score,runtime_ms:r.runtime_ms,memory_kb:r.memory_kb})),winner,finalized,last:last||null,now:new Date().toISOString()});}
 if(action==='save'&&post){if(typeof b.code!=='string'||b.code.length>40000||!Number.isInteger(b.revision))fail('Invalid draft.');const r=await q(`UPDATE entries SET code=$3,revision=revision+1,saved_at=now() WHERE contest_id=$1 AND user_id=$2 AND revision=$4 AND EXISTS(SELECT 1 FROM contests WHERE id=$1 AND ${activeSQL}) RETURNING revision`,[id,u.id,b.code,b.revision]);if(!r.rowCount)fail('Contest closed or draft changed in another tab. Reload before editing.',409);return reply(r.rows[0]);}
 if(action==='submit'&&post){
  if(typeof b.code!=='string'||!b.code.trim()||b.code.length>40000||Buffer.byteLength(b.code,'utf8')>100000||b.code.includes('\0'))fail('Enter valid Python code (maximum 40,000 characters).');
  await limit('judge:'+u.id,4,60);const sid=randomUUID();
  const input=await tx(async c=>{const {rows:[current]}=await c.query('SELECT *,starts_at<=now() AND ends_at>now() active FROM contests WHERE id=$1 FOR UPDATE',[id]);if(!current?.active||current.finalized_at)fail('Contest is closed.',409);await c.query(`INSERT INTO submissions(id,contest_id,user_id,code,kind,status,evaluation_mode) VALUES($1,$2,$3,$4,'submit','pending','open')`,[sid,id,u.id,b.code]);return current.benchmark_input;});
  try{const result=await grade(b.code,input);const updated=await q(`UPDATE submissions SET status=$2,runtime_ms=$3,memory_kb=$4,exit_code=$5,output=$6 WHERE id=$1 AND status='pending' AND created_at>now()-interval '3 minutes'`,[sid,result.status,result.runtime_ms,result.memory_kb,result.exit_code,result.output]);if(!updated.rowCount)fail('Execution exceeded the deadline.',503);return reply({...result,kind:'submit',id:sid});}
  catch(e){await q(`UPDATE submissions SET status='failed',output='Execution service unavailable. Source code saved.' WHERE id=$1 AND status='pending'`,[sid]);console.error('Judge error:',e.message);return reply({kind:'submit',status:'failed',output:'Execution service unavailable. Source code saved.',id:sid});}
 }

 fail('Not found.',404);
}
async function handler(req,{params}){try{return await dispatch(req,(await params).path.join('/'));}catch(e){if(!e.status)console.error('API error',e.code||e.message);return reply({error:e.status?e.message:'Service unavailable. Check server configuration.'},e.status||503);}}
export const GET=handler;export const POST=handler;

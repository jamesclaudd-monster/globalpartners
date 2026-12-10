// Optional CLI: creates a FREE general-purpose room. Paid rooms use the admin form.
import {randomUUID} from 'node:crypto';import {db,q} from '../lib/db.js';
const [title,starts,ends,capacity='20']=process.argv.slice(2);const n=Number(capacity);
if(!title?.trim()||title.length>200||!Number.isFinite(Date.parse(starts))||!Number.isFinite(Date.parse(ends))||Date.parse(ends)<=Math.max(Date.parse(starts),Date.now())||!Number.isInteger(n)||n<1||n>100000){console.error('Usage: npm run contest:create -- "Room title" START_ISO END_ISO MAX_PARTICIPANTS');process.exit(1);}
try{const id=randomUUID();await q('INSERT INTO contests(id,network,title,starts_at,ends_at,max_participants) VALUES($1,\'GENERAL\',$2,$3,$4,$5)',[id,title.trim(),new Date(starts),new Date(ends),n]);console.log('Created free room:',id);}finally{await db().end();}

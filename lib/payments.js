import {randomUUID} from 'node:crypto';
import {manualAmount,invoiceTimeMatches} from './manual-payment.js';
import {verifyMessage} from 'ethers';
import {q,tx} from './db.js';
import {addressOK,hashOK,same,displayUnits,matchesPayment,transferData} from './payment-core.js';
import {parseAssets,ticketOptions,invoiceAsset,validPaymentUnlock} from './payment-settings.js';
export const ACTIVE='starts_at<=now() AND ends_at>now() AND paused_at IS NULL AND closed_at IS NULL AND finalized_at IS NULL';
export const ENDED='closed_at IS NOT NULL OR finalized_at IS NOT NULL OR (paused_at IS NULL AND ends_at<=now())';
const err=(message,status=400)=>Object.assign(Error(message),{status});
const one=async(sql,args)=> (await q(sql,args)).rows[0];
const roomSQL=`SELECT *,(${ACTIVE}) active,(${ENDED}) ended FROM contests WHERE id=$1 FOR UPDATE`;
// Do not read receiving wallets from the environment. They are managed separately.
export const assets=()=>parseAssets();
async function configuredAssets(client={query:q}){
 const {rows}=await client.query('SELECT asset_key,recipient FROM payment_wallets');
 const byKey=new Map(rows.map(r=>[r.asset_key,r.recipient]));
 return assets().map(a=>({...a,recipient:byKey.get(a.key)??null}));
}
const publicAsset=({rpcUrl,...a})=>a;
export async function catalog(){return (await configuredAssets()).filter(a=>addressOK(a.recipient)).map(publicAsset);}
export async function walletSettings(){return (await configuredAssets()).map(publicAsset);}
export async function saveWallet(u,b,sessionBinding){
 const secret=process.env.PAYMENT_ADMIN_PASSWORD;
 if(typeof secret!=='string'||secret.length<24)throw err('Set a strong PAYMENT_ADMIN_PASSWORD on the server (at least 24 characters).',503);
 if(!validPaymentUnlock(b.unlockToken,sessionBinding,secret))throw err('Payment settings locked. Unlock again.',403);
 if(!assets().some(a=>a.key===b.key))throw err('Unknown payment option.');
 if(!addressOK(b.recipient))throw err('Enter a valid nonzero public EVM receiving address.');
 const recipient=b.recipient.toLowerCase();
 return tx(async c=>{
  // Serialize changes, including the first insert, per asset. Audit the old and new values.
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['payment-wallet:'+b.key]);
  const {rows:[old]}=await c.query('SELECT recipient FROM payment_wallets WHERE asset_key=$1 FOR UPDATE',[b.key]);
  await c.query(`INSERT INTO payment_wallets(asset_key,recipient,updated_by) VALUES($1,$2,$3)
   ON CONFLICT(asset_key) DO UPDATE SET recipient=EXCLUDED.recipient,updated_by=EXCLUDED.updated_by,updated_at=now()`,[b.key,recipient,u.id]);
  await c.query('INSERT INTO payment_wallet_audit(asset_key,old_recipient,new_recipient,changed_by) VALUES($1,$2,$3,$4)',[b.key,old?.recipient??null,recipient,u.id]);
  return {ok:true};
 });
}
export async function makeOptions(input){
 if(Array.isArray(input)&&input.length===0)return [];
 const configured=await configuredAssets();
 try{const tickets=ticketOptions(input,configured);for(const t of tickets){if(!t.contract)throw Error('Manual checkout requires a token, not native currency.');manualAmount(t.amount_units,t.decimals,[],()=>1);}return tickets;}catch(e){throw err(e.message);}
}
export async function counts(c,id){const {rows:[r]}=await c.query(`SELECT (SELECT count(*)::int FROM entries WHERE contest_id=$1) joined_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=$1 AND status='pending' AND expires_at>now()) reserved_count`,[id]);return r;}
export async function admitFree(id,u,b,starter){
 if(!addressOK(b.wallet)||b.consent!==true)throw err('Provide a valid public EVM wallet address and agree to publication.');
 return tx(async c=>{const {rows:[r]}=await c.query(roomSQL,[id]);if(!r)throw err('Room not found.',404);
  const {rowCount}=await c.query('SELECT 1 FROM entries WHERE contest_id=$1 AND user_id=$2',[id,u.id]);if(rowCount)return {resumed:true};
  if(!r.active)throw err('Room is not open.',409);if(r.payment_options.length)throw err('Confirmed payment required.',402);
  const count=await counts(c,id);if(r.max_participants!=null&&count.joined_count+count.reserved_count>=r.max_participants)throw err('Room is full.',409);
  await c.query('INSERT INTO entries(contest_id,user_id,wallet,code,publish_consent,wallet_chain_id) VALUES($1,$2,$3,$4,true,$5)',[id,u.id,b.wallet.toLowerCase(),r.starter_code??starter,Number.isSafeInteger(b.chain_id)&&b.chain_id>0?b.chain_id:null]);return {resumed:false};
 });
}
const message=i=>`GlobalPartners room entry wallet verification\nWebsite: ${process.env.APP_ORIGIN||'http://localhost:3000'}\nRoom: ${i.contest_id}\nInvoice: ${i.id}\nParticipant: ${i.user_id}\nWallet: ${i.sender}\nNetwork ID: ${i.chain_id}\nRecipient: ${i.recipient}\nAsset: ${i.token_contract||'native'}\nAmount (base units): ${i.amount_units}\nThis signature proves wallet ownership only. It does not authorize a transfer.`;
function view(i){return {...i,amount:displayUnits(i.amount_units,i.decimals),ticket_amount:displayUnits(i.ticket_amount_units??i.amount_units,i.decimals),...(i.payment_method==='manual'?{}:{message:message(i)})};}
export async function myPayments(id,u){const {rows}=await q(`SELECT * FROM entry_payments WHERE contest_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 30`,[id,u.id]);return rows.map(view);}
export async function quote(id,u,b){
 if(!addressOK(b.wallet)||b.consent!==true||b.accept_terms!==true)throw err('Confirm wallet address, payment terms and publication consent.');
 return tx(async c=>{const {rows:[r]}=await c.query(roomSQL,[id]);if(!r?.active)throw err('Room is not open.',409);
  if(!r.payment_options.length)throw err('This room is free.');
  if((await c.query('SELECT 1 FROM entries WHERE contest_id=$1 AND user_id=$2',[id,u.id])).rowCount)throw err('You already joined.',409);
  const {rows:[old]}=await c.query(`SELECT * FROM entry_payments WHERE contest_id=$1 AND user_id=$2 AND (status IN ('confirmed','needs_review') OR tx_hash IS NOT NULL OR authorized_at IS NOT NULL OR (status='pending' AND expires_at>now())) ORDER BY created_at DESC LIMIT 1`,[id,u.id]);
  if(old)return view(old);
  const ticket=r.payment_options.find(x=>x.key===b.asset_key);if(!ticket)throw err('Select an available payment option.');
  const a=invoiceAsset(ticket,(await configuredAssets(c)).find(x=>x.key===ticket.key));
  if(!a)throw err('Payment option is temporarily unavailable. Contact support.',503);
  const count=await counts(c,id);if(r.max_participants!=null&&count.joined_count+count.reserved_count>=r.max_participants)throw err('Room is full.',409);
  // Serialize invoice amounts across all rooms sharing a token and receiving address.
  // Do not reuse an amount during any overlapping invoice window, even after confirmation.
  if(!a.contract)throw err('Manual checkout requires a configured token.');
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['manual-invoice:'+a.key+':'+a.recipient]);
  const {rows:used}=await c.query(`SELECT amount_units FROM entry_payments WHERE chain_id=$1 AND lower(recipient)=lower($2) AND lower(token_contract)=lower($3) AND expires_at>=now()-interval '2 seconds'`,[a.chain_id,a.recipient,a.contract]);
  if(Date.parse(r.ends_at)<=Date.now()+3000)throw err('Room is ending. Do not send payment.',409);
  let amount;try{amount=manualAmount(a.amount_units,a.decimals,used.map(x=>x.amount_units));}catch(e){throw err(e.message,409);}
  const {rows:[i]}=await c.query(`INSERT INTO entry_payments(id,contest_id,user_id,sender,recipient,chain_id,asset_key,symbol,token_contract,decimals,amount_units,confirmations_required,terms,expires_at,authorized_at,payment_method,ticket_amount_units) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,LEAST(clock_timestamp()+interval '20 minutes',$14::timestamptz),clock_timestamp(),'manual',$15) RETURNING *`,[randomUUID(),id,u.id,b.wallet.toLowerCase(),a.recipient,a.chain_id,a.key,a.symbol,a.contract,a.decimals,amount,a.confirmations,r.payment_terms,r.ends_at,a.amount_units]);
  return view(i);
 });
}
export async function authorize(id,u,b){
 const i=await one('SELECT * FROM entry_payments WHERE id=$1 AND user_id=$2',[id,u.id]);if(!i)throw err('Invoice not found.',404);
 if(i.payment_method==='manual')throw err('Manual invoices do not use wallet signatures.',409);
 if(typeof b.signature!=='string'||b.signature.length>300)throw err('Wallet signature required.');
 let verified=false;try{verified=same(verifyMessage(message(i),b.signature),i.sender);}catch{}if(!verified)throw err('Signature does not match the invoice wallet.',403);
 return tx(async c=>{const {rows:[r]}=await c.query(roomSQL,[i.contest_id]);if(!r?.active)throw err('Room is not accepting payments.',409);
  const {rows:[current]}=await c.query(`UPDATE entry_payments SET authorized_at=COALESCE(authorized_at,now()) WHERE id=$1 AND status='pending' AND tx_hash IS NULL AND expires_at>now() RETURNING *`,[id]);if(!current)throw err('Invoice expired or already has a transaction. Do not pay again.',409);
  return view(current);
 });
}
export async function attach(id,u,hash){
 if(!hashOK(hash))throw err('Enter a valid transaction hash.');hash=hash.toLowerCase();
 try{const {rows:[i]}=await q(`UPDATE entry_payments SET tx_hash=$3 WHERE id=$1 AND user_id=$2 AND authorized_at IS NOT NULL AND status='pending' AND (tx_hash IS NULL OR tx_hash=$3) RETURNING *`,[id,u.id,hash]);if(!i)throw err('Invoice is not authorized or already has a different transaction.',409);return view(i);}catch(e){if(e.code==='23505')throw err('Transaction already assigned to an invoice.',409);throw e;}
}
async function rpc(a,method,params=[]){
 const r=await fetch(a.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(10000),redirect:'error',cache:'no-store'});
 if(!r.ok)throw Error('Blockchain RPC unavailable');const body=await r.json();if(body.error||!Object.hasOwn(body,'result'))throw Error('Blockchain RPC unavailable');return body.result;
}
export async function verifyInvoice(id,starter){
 const i=await one('SELECT * FROM entry_payments WHERE id=$1',[id]);if(!i)throw err('Invoice not found.',404);
 if(i.status!=='pending'||!i.tx_hash||!i.authorized_at)return view(i);
 await q('UPDATE entry_payments SET last_checked_at=now() WHERE id=$1',[id]);
 const a=assets().find(x=>x.key===i.asset_key);if(!a)throw Error('Payment network is not configured');
 if(BigInt(await rpc(a,'eth_chainId'))!==BigInt(i.chain_id))throw Error('RPC network mismatch');
 const [transaction,receipt,head]=await Promise.all([rpc(a,'eth_getTransactionByHash',[i.tx_hash]),rpc(a,'eth_getTransactionReceipt',[i.tx_hash]),rpc(a,'eth_blockNumber')]);
 if(!transaction||!receipt||!receipt.blockNumber)return {...view(i),detail:'Awaiting blockchain inclusion.'};
 const confirmations=BigInt(head)-BigInt(receipt.blockNumber)+1n;if(confirmations<BigInt(i.confirmations_required))return {...view(i),detail:`Waiting for confirmations (${confirmations<0n?0n:confirmations}/${i.confirmations_required}).`};
 const block=await rpc(a,'eth_getBlockByNumber',[receipt.blockNumber,false]);if(!block||!same(block.hash,receipt.blockHash))return {...view(i),detail:'Waiting for canonical block confirmation.'};
 const timestamp=Number(BigInt(block.timestamp))*1000;
 const match=matchesPayment(i,transaction,receipt),inWindow=invoiceTimeMatches(i,timestamp);
 return tx(async c=>{
  const {rows:[r]}=await c.query(roomSQL,[i.contest_id]);const {rows:[p]}=await c.query('SELECT * FROM entry_payments WHERE id=$1 FOR UPDATE',[id]);if(p.status!=='pending')return view(p);
  const {rows:[n]}=await c.query('SELECT count(*)::int n FROM entries WHERE contest_id=$1',[i.contest_id]);
  const already=(await c.query('SELECT 1 FROM entries WHERE contest_id=$1 AND user_id=$2',[i.contest_id,i.user_id])).rowCount;
  // Count other still-reserved slots when admitting an expired invoice after late confirmation.
  const {rows:[reserved]}=await c.query(`SELECT count(*)::int n FROM entry_payments WHERE contest_id=$1 AND id<>$2 AND status='pending' AND expires_at>now()`,[i.contest_id,id]);
  let claimed=false;
  if(match&&inWindow){const result=await c.query(`INSERT INTO entry_payment_claims(chain_id,tx_hash,invoice_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING invoice_id`,[i.chain_id,i.tx_hash,id]);claimed=!!result.rowCount;if(!claimed){const {rows:[owner]}=await c.query('SELECT invoice_id FROM entry_payment_claims WHERE chain_id=$1 AND tx_hash=$2',[i.chain_id,i.tx_hash]);claimed=owner?.invoice_id===id;}}
  const reason=!match?'Transaction did not match invoice (sender, recipient, token, amount or success).':!inWindow?'Transaction mined outside the invoice window; contact support.':!claimed?'Transaction already used for another invoice; contact support.':!r||r.ended||already?'Payment received but room is closed or entry already exists; contact support.':r.max_participants!=null&&n.n+reserved.n>=r.max_participants?'Payment received but no reserved seat remains; contact support.':null;
  if(reason){const {rows:[v]}=await c.query(`UPDATE entry_payments SET status='needs_review',detail=$2,block_number=$3 WHERE id=$1 RETURNING *`,[id,reason,BigInt(receipt.blockNumber).toString()]);return view(v);}
  await c.query(`INSERT INTO entries(contest_id,user_id,wallet,code,publish_consent,wallet_chain_id,payment_invoice_id) VALUES($1,$2,$3,$4,true,$5,$6)`,[i.contest_id,i.user_id,i.sender,r.starter_code??starter,i.chain_id,id]);
  const {rows:[v]}=await c.query(`UPDATE entry_payments SET status='confirmed',confirmed_at=now(),block_number=$2,detail='Payment confirmed. Entry registered.' WHERE id=$1 RETURNING *`,[id,BigInt(receipt.blockNumber).toString()]);return view(v);
 });
}
export async function checkOwned(id,u,starter){const i=await one('SELECT id FROM entry_payments WHERE id=$1 AND user_id=$2',[id,u.id]);if(!i)throw err('Invoice not found.',404);return verifyInvoice(id,starter);}
export {transferData};

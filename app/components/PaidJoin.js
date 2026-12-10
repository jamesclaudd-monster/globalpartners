'use client';
import {ActionButton,Surface} from './MaterialUI.js';
import {useEffect,useState,useRef} from 'react';
async function api(path,data){const r=await fetch('/api/'+path,{cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const v=await r.json();if(!r.ok)throw Error(v.error||'Request failed');return v;}
const shortNetwork=i=>Number(i.chain_id)===1?'Ethereum (ERC-20)':Number(i.chain_id)===56?'BNB Smart Chain (BEP-20)':`Chain ${i.chain_id}`;
export default function PaidJoin({contest,onConfirmed}){
 const [asset,setAsset]=useState(contest.payment_options[0]?.key||''),[wallet,setWallet]=useState(''),[agree,setAgree]=useState(false),[consent,setConsent]=useState(false),[invoice,setInvoice]=useState(null),[hash,setHash]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[history,setHistory]=useState([]),[clock,setClock]=useState(Date.now());
 const callback=useRef(onConfirmed),called=useRef(false);callback.current=onConfirmed;
 const path=`contests/${contest.id}/`;
 useEffect(()=>{let alive=true;api(path+'payments').then(r=>{if(!alive)return;setHistory(r.payments);const latest=r.payments.find(i=>i.status!=='pending'||i.tx_hash||Date.parse(i.expires_at)>Date.now()||i.authorized_at);if(latest){setInvoice(latest);setHash(latest.tx_hash||'');}}).catch(e=>{if(alive)setMessage(e.message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[contest.id]);
 useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(t);},[]);
 useEffect(()=>{if(invoice?.status==='confirmed'&&!called.current){called.current=true;callback.current();}},[invoice?.status]);
 useEffect(()=>{if(!invoice?.tx_hash||invoice.status!=='pending')return;let active=true,running=false;async function check(){if(running)return;running=true;try{const r=await api(path+'payment-check',{invoice_id:invoice.id});if(active){setInvoice(r.invoice);setMessage('');}}catch(e){if(active)setMessage('Verification temporarily unavailable. Do not pay again. '+e.message);}finally{running=false;}}check();const timer=setInterval(check,12000);return()=>{active=false;clearInterval(timer);};},[invoice?.id,invoice?.tx_hash,invoice?.status]);
 async function work(fn){setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e.message||'Request failed.');}finally{setBusy(false);}}
 async function create(e){e.preventDefault();await work(async()=>{const r=await api(path+'quote',{asset_key:asset,wallet:wallet.trim(),accept_terms:agree,consent});setInvoice(r.invoice);setHash(r.invoice.tx_hash||'');});}
 async function register(e){e.preventDefault();await work(async()=>{const r=await api(path+'attach',{invoice_id:invoice.id,tx_hash:hash.trim()});setInvoice(r.invoice);setHash(r.invoice.tx_hash);});}
 async function copy(value){try{await navigator.clipboard.writeText(value);setMessage('Copied.');}catch{setMessage('Select the displayed text and copy it manually.');}}
 if(loading)return <p>Loading payment status…</p>;
 const selected=contest.payment_options.find(a=>a.key===asset),expired=invoice&&Date.parse(invoice.expires_at)<=clock,manual=invoice?.payment_method==='manual';
 return <div>{message&&<p role="status" className="message">{message}</p>}{!invoice?<form onSubmit={create}>
 <p>Select a payment ticket. No wallet connection or wallet signature is required. You will receive an invoice with an exact amount and destination.</p>
 <label>Payment option<select value={asset} onChange={e=>setAsset(e.target.value)}>{contest.payment_options.map(a=><option key={a.key} value={a.key}>{a.symbol} ({a.network}) — {a.amount} {a.symbol}</option>)}</select></label>
 {selected&&<p>Ticket price: <strong>{selected.amount} {selected.symbol}</strong><br/>A small invoice-specific discount (at most 1% and less than 0.1 token) identifies your payment. Network gas fees are additional.</p>}
 <label>Public sender wallet address<input required pattern="0x[0-9a-fA-F]{40}" placeholder="0x…" maxLength={42} value={wallet} onChange={e=>setWallet(e.target.value)}/></label><p className="muted">Use the actual sending address of a self-custody wallet. Exchange withdrawals and contract/batched transfers are not supported.</p>
 <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{contest.payment_terms}</p>
 <label className="check"><input required type="checkbox" checked={agree} onChange={e=>setAgree(e.target.checked)}/>I understand the entry fee, exact invoice amount, cancellation and refund terms.</label>
 <label className="check"><input required type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I agree that my username and winning submission may be displayed.</label>
 <ActionButton className="primary" disabled={busy||!contest.active||!selected}>Create payment invoice</ActionButton></form>:<>
 <h3>{invoice.status==='confirmed'?'Payment confirmed':invoice.status==='needs_review'?'Payment needs review':'Payment invoice'}</h3>
 <p>Network: <strong>{shortNetwork(invoice)}</strong> · {invoice.symbol}<br/>Ticket price: {invoice.ticket_amount??invoice.amount} {invoice.symbol}<br/>Expires: {new Date(invoice.expires_at).toLocaleString()}<br/>Invoice: {invoice.id}</p>
 {manual&&<><label>Exact amount to send<input readOnly value={invoice.amount}/></label><ActionButton type="button" className="outline" onClick={()=>copy(invoice.amount)}>Copy amount</ActionButton></>}
 <label>Receiving address<input readOnly value={invoice.recipient}/></label><ActionButton type="button" className="outline" onClick={()=>copy(invoice.recipient)}>Copy address</ActionButton>
 <p style={{overflowWrap:'anywhere'}}>Sender: {invoice.sender}<br/>Token contract: {invoice.token_contract||'Native currency'}</p>
 <p style={{whiteSpace:'pre-wrap'}}>{invoice.terms}</p><p role="status">{invoice.detail||'Waiting for payment.'}</p>
 {invoice.status==='pending'&&<>{!invoice.tx_hash&&!expired&&manual&&<p>Open your own wallet separately. Send exactly {invoice.amount} {invoice.symbol} to the address above, using the displayed network and sender. Do not round the amount, send another token, or pay twice. After sending, paste the transaction hash below.</p>}
 {!manual&&!invoice.authorized_at&&<p>This older invoice was created before manual checkout. Do not pay it. Wait for its expiry or contact support.</p>}
 {expired&&!invoice.tx_hash&&<p>Invoice expired. Do not initiate a new transfer. If you already sent a transaction, submit its hash below or contact support.</p>}
 {invoice.authorized_at&&!invoice.tx_hash&&<form onSubmit={register}><label>Transaction hash (TxID)<input value={hash} pattern="0x[0-9a-fA-F]{64}" maxLength={66} onChange={e=>setHash(e.target.value)} placeholder="0x…" required/></label><ActionButton className="primary" disabled={busy}>Verify payment</ActionButton></form>}
 {invoice.tx_hash&&<p style={{overflowWrap:'anywhere'}}>Transaction: {invoice.tx_hash}<br/>Checking automatically. You may close this dialog and reopen it later.</p>}</>}
 {invoice.status==='needs_review'&&<p>Do not pay again. Contact support with the invoice ID and transaction hash.</p>}{invoice.status==='confirmed'&&<ActionButton className="primary" onClick={()=>callback.current()}>Open confirmed entry</ActionButton>}</>}
 {history.length>1&&<details><summary>Previous invoices</summary>{history.map(i=><p key={i.id}><ActionButton className="ghost" onClick={()=>{setInvoice(i);setHash(i.tx_hash||'');}}>{i.id} · {i.status}</ActionButton></p>)}</details>}
 <p className="muted">Never enter your wallet password, recovery phrase or private key on this site.</p></div>;
}

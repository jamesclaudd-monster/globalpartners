import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manualAmount,invoiceTimeMatches} from '../lib/manual-payment.js';
import {units,displayUnits,matchesPayment,transferData} from '../lib/payment-core.js';
import {parseAssets} from '../lib/payment-settings.js';
import {readFileSync} from 'node:fs';
test('manual invoice amount is unique and is a discount, at both token precisions',()=>{
 for(const decimals of [6,18]){
  const base=units('5',decimals),a=manualAmount(base,decimals,[],()=>1),b=manualAmount(base,decimals,[a],()=>1);
  assert.equal(displayUnits(a,decimals),'4.999999');assert.equal(displayUnits(b,decimals),'4.999998');assert(BigInt(a)<BigInt(base));assert(BigInt(b)<BigInt(base));
 }
});
test('tiny tickets and exhausted amount space fail safely',()=>{assert.throws(()=>manualAmount('1',6));assert.throws(()=>manualAmount('100',6,['99'],()=>1));assert.throws(()=>manualAmount('100000',5));});
test('manual invoice cannot claim a transaction mined before invoice creation',()=>{const i={payment_method:'manual',authorized_at:'2026-12-09T00:00:00.500Z',expires_at:'2026-12-09T00:20:00Z'};assert(!invoiceTimeMatches(i,Date.parse('2026-12-09T00:00:00Z')));assert(invoiceTimeMatches(i,Date.parse('2026-12-09T00:00:01Z')));assert(!invoiceTimeMatches(i,Date.parse('2026-12-09T00:20:01Z')));});
test('manual token payment still requires exact transfer, sender, recipient and success',()=>{const sender='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40),token='0x'+'3'.repeat(40),hash='0x'+'4'.repeat(64),block='0x'+'5'.repeat(64),amount=manualAmount('5000000',6,[],()=>1);const i={sender,recipient,token_contract:token,tx_hash:hash,amount_units:amount};const transaction={from:sender,to:token,hash,blockHash:block,blockNumber:'0x1',value:'0x0',input:transferData(recipient,amount)};const topic=a=>'0x'+a.slice(2).padStart(64,'0');const receipt={status:'0x1',from:sender,to:token,transactionHash:hash,blockHash:block,blockNumber:'0x1',logs:[{address:token,topics:['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',topic(sender),topic(recipient)],data:'0x'+BigInt(amount).toString(16)}]};assert(matchesPayment(i,transaction,receipt));assert(!matchesPayment({...i,amount_units:'5000000'},transaction,receipt));assert(!matchesPayment({...i,sender:recipient},transaction,receipt));assert(!matchesPayment(i,transaction,{...receipt,status:'0x0'}));});
test('mainnet sample contains exactly four distinct tokens with expected precisions',()=>{const line=readFileSync(new URL('../CRYPTO-MAINNET-OPTIONS.txt',import.meta.url),'utf8').trim();const assets=parseAssets(line.slice(line.indexOf("'")+1,-1));assert.deepEqual(assets.map(a=>[a.chain_id,a.symbol,a.decimals]),[[1,'USDC',6],[1,'USDT',6],[56,'USDC',18],[56,'USDT',18]]);});

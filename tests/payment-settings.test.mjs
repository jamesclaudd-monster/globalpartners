import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseAssets,passwordMatches,ticketOptions,invoiceAsset,createPaymentUnlock,validPaymentUnlock,PAYMENT_UNLOCK_MS} from '../lib/payment-settings.js';
const address='0x'+'1'.repeat(40),next='0x'+'2'.repeat(40);
const config=[{chainId:84532,name:'Base Sepolia',rpcUrl:'https://example.invalid',recipient:address,confirmations:3,assets:[{symbol:'ETH',decimals:18,contract:null},{symbol:'USDC',decimals:6,contract:'0x'+'3'.repeat(40)}]}];
const assets=parseAssets(JSON.stringify(config));
test('environment defines networks and tokens without receiving wallets',()=>{assert.equal(assets.length,2);assert.equal(assets[0].recipient,undefined);assert.equal(parseAssets(JSON.stringify([{...config[0],recipient:undefined}])).length,2);assert.throws(()=>parseAssets(JSON.stringify([...config,...config])));});
test('password requires configured strong secret and exact match',()=>{const s='a-long-random-example-secret-123';assert.equal(passwordMatches(s,s),true);assert.equal(passwordMatches(s+'x',s),false);assert.equal(passwordMatches('short','short'),false);assert.equal(passwordMatches(null,s),false);});
test('ticket uses exact amount and no RPC or wallet, and requires configured recipient',()=>{const a={...assets[1],recipient:address};const p={key:a.key,amount:'5.123456'};const [t]=ticketOptions([p],[a]);assert.equal(t.amount_units,'5123456');assert.equal(t.recipient,undefined);assert.equal(t.rpcUrl,undefined);assert.throws(()=>ticketOptions([p],[assets[1]]));assert.throws(()=>ticketOptions([p,p],[a]));assert.throws(()=>ticketOptions([{...p,amount:'0'}],[a]));});
test('new invoice gets current destination without mutating earlier invoice',()=>{const a={...assets[1],recipient:address};const [t]=ticketOptions([{key:a.key,amount:'5'}],[a]);const first=invoiceAsset(t,a);const second=invoiceAsset(t,{...a,recipient:next,confirmations:8});assert.equal(first.recipient,address);assert.equal(second.recipient,next);assert.equal(second.confirmations,8);assert.equal(invoiceAsset(t,{...a,decimals:18}),null);assert.equal(invoiceAsset(t,{...a,recipient:null}),null);});

test('payment unlock expires and is bound to exact admin session and password',()=>{
 const secret='a-long-random-example-secret-123',session='admin-session-one',now=1760000000000;
 const {unlockToken,expiresAt}=createPaymentUnlock(session,secret,now);
 assert.equal(expiresAt,now+PAYMENT_UNLOCK_MS);
 assert.equal(validPaymentUnlock(unlockToken,session,secret,now),true);
 assert.equal(validPaymentUnlock(unlockToken,'different-session',secret,now),false);
 assert.equal(validPaymentUnlock(unlockToken,session,secret+'x',now),false);
 assert.equal(validPaymentUnlock(unlockToken,session,secret,expiresAt),false);
 assert.equal(validPaymentUnlock(unlockToken.slice(0,-1)+(unlockToken.endsWith('a')?'b':'a'),session,secret,now),false);
 assert.equal(validPaymentUnlock('',session,secret,now),false);
});

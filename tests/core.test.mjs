import test from 'node:test';import assert from 'node:assert/strict';import {hashPassword,verifyPassword,otp,otpHash,validWallet,token,digest} from '../lib/security.js';import {scoreReview} from '../lib/challenge.js';
test('scrypt passwords are salted and verified',async()=>{const a=await hashPassword('strong-password'),b=await hashPassword('strong-password');assert.notEqual(a,b);assert.equal(await verifyPassword('strong-password',a),true);assert.equal(await verifyPassword('wrong',a),false);});
test('OTP is six digits and bound to an account',()=>{process.env.APP_SECRET='a'.repeat(64);const c=otp();assert.match(c,/^\d{6}$/);assert.notEqual(otpHash('a',c),otpHash('b',c));});
test('public EVM wallet format, not private keys',()=>{assert.equal(validWallet('0x'+'a'.repeat(40)),true);assert.equal(validWallet('0x'+'a'.repeat(64)),false);});
test('session tokens are random and hashed',()=>{assert.notEqual(token(),token());assert.equal(digest(token()).length,64);});
test('review scoring and bounds',()=>{assert.equal(scoreReview({accuracy:100,speed:80,memory:60,quality:90}),87);assert.throws(()=>scoreReview({accuracy:101,speed:80,memory:60,quality:90}));});

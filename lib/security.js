import {randomBytes,randomInt,scrypt as rawScrypt,timingSafeEqual,createHash,createHmac} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(rawScrypt);
export const token=()=>randomBytes(32).toString('hex');
export const digest=s=>createHash('sha256').update(s).digest('hex');
export function otpHash(id,code){const secret=process.env.APP_SECRET;if(!secret||secret.length<32)throw new Error('Set APP_SECRET to at least 32 characters');return createHmac('sha256',secret).update(`${id}:${code}`).digest('hex');}
export const otp=()=>String(randomInt(0,1000000)).padStart(6,'0');
export async function hashPassword(p){const salt=randomBytes(16).toString('hex');return salt+':'+(await scrypt(p,salt,64)).toString('hex');}
export async function verifyPassword(p,encoded){const [salt,h]=encoded.split(':');if(!salt||!h)return false;const expected=Buffer.from(h,'hex'),actual=await scrypt(p,salt,64);return expected.length===actual.length&&timingSafeEqual(expected,actual);}
export const validWallet=s=>/^0x[a-fA-F0-9]{40}$/.test(s);
export const validId=s=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);

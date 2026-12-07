import {createHash,randomInt} from 'node:crypto';
export const description='Read one JSON object from standard input. It contains symbol (ASCII letters), decimals (integer), and supply (a non-negative integer represented as a string). Convert symbol to uppercase, convert decimals and supply to canonical decimal strings (no leading zeros), join the three values with |, and print the lowercase SHA-256 hexadecimal digest of the UTF-8 string. No other output. This is a synthetic feature-hash benchmark, not a real token protocol or AI model.';
export const starter=`import json\nimport hashlib\n\ndata = json.loads(input())\n# TODO: normalize fields and print the SHA-256 digest\n`;
export const examples=[{symbol:'eth',decimals:18,supply:'1000'},{symbol:'bnb',decimals:8,supply:'00042'}];
export function answer(x){return createHash('sha256').update(`${x.symbol.toUpperCase()}|${x.decimals}|${BigInt(x.supply)}`).digest('hex');}
export function cases(hidden){if(!hidden)return examples;return [...examples,...Array.from({length:3},()=>({symbol:['abc','xyz','token','usdc'][randomInt(4)],decimals:randomInt(19),supply:'00'+String(randomInt(1,1000000000))}))];}

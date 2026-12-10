// Exact integer amounts; never use floating-point arithmetic for blockchain amounts.
export const addressOK = x => typeof x==='string' && /^0x[0-9a-f]{40}$/i.test(x) && !/^0x0{40}$/i.test(x);
export const hashOK = x => typeof x==='string' && /^0x[0-9a-f]{64}$/i.test(x);
export const same = (a,b) => typeof a==='string' && typeof b==='string' && a.toLowerCase()===b.toLowerCase();
export function units(value,decimals){
 if(typeof value!=='string'||!/^\d{1,50}(\.\d{1,36})?$/.test(value)||!Number.isInteger(decimals)||decimals<0||decimals>36)throw Error('Use a positive decimal amount.');
 const [whole,fraction='']=value.split('.');if(fraction.length>decimals)throw Error('Too many decimal places.');
 const n=BigInt(whole)*10n**BigInt(decimals)+BigInt((fraction.padEnd(decimals,'0')||'0'));
 if(n<=0n||n>=2n**256n)throw Error('Amount out of range.');return n.toString();
}
export function displayUnits(value,decimals){const v=String(value).padStart(decimals+1,'0');if(!decimals)return v;const frac=v.slice(-decimals).replace(/0+$/,'');return v.slice(0,-decimals)+(frac?'.'+frac:'');}
const wordAddress=a=>a.slice(2).toLowerCase().padStart(64,'0');
export const transferData=(to,amount)=>'0xa9059cbb'+wordAddress(to)+BigInt(amount).toString(16).padStart(64,'0');
const transferTopic='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export function matchesPayment(invoice,transaction,receipt){
 try{
  if(!same(transaction.hash,invoice.tx_hash)||!same(receipt.transactionHash,invoice.tx_hash)||BigInt(receipt.status)!==1n||!same(transaction.from,invoice.sender)||!same(receipt.from,invoice.sender)||!same(transaction.blockHash,receipt.blockHash)||BigInt(transaction.blockNumber)!==BigInt(receipt.blockNumber))return false;
  const amount=BigInt(invoice.amount_units);
  if(!invoice.token_contract)return same(transaction.to,invoice.recipient)&&same(receipt.to,invoice.recipient)&&BigInt(transaction.value)===amount&&(transaction.input==='0x'||transaction.input==='0x0');
  if(!same(transaction.to,invoice.token_contract)||!same(receipt.to,invoice.token_contract)||BigInt(transaction.value)!==0n||!same(transaction.input,transferData(invoice.recipient,amount)))return false;
  const logs=receipt.logs.filter(l=>!l.removed&&same(l.address,invoice.token_contract)&&same(l.topics?.[0],transferTopic)&&same(l.topics?.[1],'0x'+wordAddress(invoice.sender))&&same(l.topics?.[2],'0x'+wordAddress(invoice.recipient)));
  return logs.length===1&&BigInt(logs[0].data)===amount;
 }catch{return false;}
}

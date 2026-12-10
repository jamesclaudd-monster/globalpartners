import {randomInt} from 'node:crypto';
// Use a small, disclosed discount, never a surcharge. Up to six decimal places
// of differentiation works for the four supported stablecoins.
export function manualAmount(baseUnits,decimals,occupied=[],pick=randomInt){
 const base=BigInt(baseUnits);
 if(!Number.isInteger(decimals)||decimals<6||decimals>36||base<=0n)throw Error('Manual tickets require a token with at least six decimals.');
 const step=10n**BigInt(decimals-6);
 const max=Number([99999n,base/(100n*step),(base-1n)/step].reduce((a,b)=>a<b?a:b));
 if(max<1)throw Error('Ticket price is too small for a unique manual payment amount.');
 const used=new Set(occupied.map(String));
 const start=pick(1,max+1);
 for(let n=0;n<max;n++){
  const discount=1+(start-1+n)%max;
  const amount=String(base-BigInt(discount)*step);
  if(!used.has(amount))return amount;
 }
 throw Error('No unique invoice amount available. Try later.');
}
export function invoiceTimeMatches(i,timestamp){
 const start=Date.parse(i.authorized_at),end=Date.parse(i.expires_at);
 const earliest=i.payment_method==='manual'?Math.ceil(start/1000)*1000:Math.floor(start/1000)*1000;
 return Number.isFinite(timestamp)&&timestamp>=earliest&&timestamp<=end;
}

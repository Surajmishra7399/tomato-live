import {createHmac,timingSafeEqual} from 'node:crypto';
export function verifyWebhook(rawBody:Buffer,signature:string,secret:string){
  if(!signature||!secret)return false;
  const expected=createHmac('sha256',secret).update(rawBody).digest('hex');
  const a=Buffer.from(expected,'hex'),b=Buffer.from(signature,'hex');
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function canAccessRole(actual:string,allowed:string[]){return allowed.includes(actual);}

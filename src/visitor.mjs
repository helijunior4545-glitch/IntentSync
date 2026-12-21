import {randomBytes} from 'node:crypto';
const sessions=new Map();let windowStart=Date.now(),created=0,paid=0;
export function visitor(cookie,now=Date.now()){
 for(const [k,v] of sessions)if(v.expires<=now)sessions.delete(k);
 if(now-windowStart>=3600000){windowStart=now;created=0;paid=0;}
 const id=/(?:^|;\s*)intentsync=([a-f0-9]{64})(?:;|$)/.exec(cookie||'')?.[1];
 if(id&&sessions.has(id))return {id,state:sessions.get(id),fresh:false};
 if(sessions.size>=1000||created>=200)return null;
 const key=randomBytes(32).toString('hex'),state={expires:now+3600000,local:0,ai:0,checks:0,access:0,ownerStart:0,ownerFinish:0,monitor:0,ownerAction:0};sessions.set(key,state);created++;return {id:key,state,fresh:true};
}
export function allow(state,kind){const limits={local:30,ai:3,checks:3,access:12,ownerStart:2,ownerFinish:6,monitor:10,ownerAction:6};if(!(kind in limits)||state[kind]>=limits[kind])return false;if(['ai','checks','ownerStart','ownerFinish','monitor','ownerAction'].includes(kind)&&paid>=60)return false;state[kind]++;if(['ai','checks','ownerStart','ownerFinish','monitor','ownerAction'].includes(kind))paid++;return true;}

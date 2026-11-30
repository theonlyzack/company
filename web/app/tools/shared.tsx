'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useDemo,routeFor} from '@/components/shell';
import {Button} from '@/components/ui';
import type {FinanceState} from '@/lib/finance';
import {cash,localDate} from '@/lib/finance';
import './tools.css';
export type Recommendation={problem:string;impact:string;action:string;savings:string;assumptions:string};
export type Conversation={id:string;question:string;recommendation:Recommendation;explanation:string;provider:string;notice?:string};
export type Permissions={scopes:string[];external_model:boolean};
export type Plan={code:string;monthly_price:number;yearly_price:number|null;currency:string;daily_questions:number;max_active_rules:number};
export type Rule={kind:string;title:string;description:string;enabled:boolean};
export type Notice={id:string;title:string;body:string;destination:string;read_at:string|null;created_at:string};
export type Activity={action:string;details:string;created_at:string};
export const scopes=['income','expenses','budgets','goals','housing','shopping','investments','objectives'];
export const plans:Plan[]=[['free',0,5,2],['premium',7.99,30,5],['pro',29,100,7],['company',199.99,250,7]].map(([code,p,q,r])=>({code:String(code),monthly_price:Number(p),yearly_price:code==='premium'?89.99:code==='company'?1919.90:null,daily_questions:Number(q),max_active_rules:Number(r),currency:'USD'}));
export const rules:Rule[]=[
 ['budget','Budget alerts','Check recorded spending against your category limits.'],['recurring','Recurring expenses','Identify expenses that repeat across months.'],['savings','Savings simulations','Preview your enabled monthly savings rules.'],['promotion','Promotion alerts','Find dated offers for items on your shopping list.'],['rent','Rent opportunities','Compare saved homes with your rent ceiling.'],['milestone','Savings milestones','Mark each quarter of a savings goal.'],['research','Investment research','Review educational notes for your watchlist.']
].map(([kind,title,description])=>({kind,title,description,enabled:false}));
export function readDemo<T>(key:string,fallback:T):T {try{return JSON.parse(sessionStorage.getItem('folio-tools-'+key)||'null')??fallback;}catch{return fallback;}}
export function writeDemo(key:string,value:unknown){sessionStorage.setItem('folio-tools-'+key,JSON.stringify(value));}
export function demoPlan(){return plans.find(p=>p.code===readDemo('plan','free'))??plans[0];}
export async function api<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/tools/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const data=await r.json().catch(()=>({}));if(!r.ok){const detail=data.detail??data.error;throw Error(typeof detail==='string'?detail:'The request could not be completed. Check your entries and try again.');}return data as T;
}
export function useTool<T>(path:string,demoValue:()=>T){
 const demo=useDemo();const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[version,setVersion]=useState(0);
 useEffect(()=>{let active=true;setError('');(demo?Promise.resolve().then(demoValue):api<T>(path)).then(value=>{if(active)setData(value)}).catch(e=>{if(active)setError(String(e.message))});return()=>{active=false};},[demo,path,version]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();setVersion(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Request failed.')}finally{setBusy(false);}}
 return {demo,data,error,busy,run,href:(to:string)=>routeFor(to,demo),reload:()=>setVersion(n=>n+1)};
}
export function Feedback({error,loaded,reload}:{error:string;loaded:boolean;reload:()=>void}){return error?<div role="alert" className="tool-error">{error} <Button variant="ghost" onClick={reload}>Retry</Button></div>:loaded?null:<p role="status">Loading…</p>;}
export function Surface({children}:{children:ReactNode}){return <div className="tool-surface">{children}</div>;}
export function demoReply(q:string,state:FinanceState|null,permissions:Permissions):Conversation{
 const currency=state?.profile.currency??'USD',month=localDate().slice(0,7),tables=state?.tables??{},can=(key:string)=>permissions.scopes.includes(key);
 const incomes=can('income')?(tables.income_sources??[]).filter(x=>x.currency===currency):[],expenses=can('expenses')?(tables.transactions??[]).filter(x=>x.currency===currency&&String(x.occurred_on).startsWith(month)&&String(x.occurred_on)<=localDate()):[];
 const income=incomes.reduce((s,r)=>s+Number(r.amount)*({monthly:1,weekly:52/12,biweekly:26/12,annual:1/12}[String(r.frequency)]??1),0),spent=expenses.reduce((s,r)=>s+Number(r.amount),0);
 const by:Record<string,number>={};for(const r of expenses){const k=String(r.category);by[k]=(by[k]??0)+Number(r.amount);}
 const top=Object.entries(by).sort((a,b)=>b[1]-a[1])[0];const fmt=(v:number)=>cash(v,currency);
 let rec:Recommendation={problem:'A monthly estimate needs more information.',impact:'Missing income or expenses cannot be treated as zero.',action:'Allow both income and expenses and enter values in your preferred currency.',savings:'Insufficient information.',assumptions:'This demo uses authorized sample entries from your browser.'};
 if(incomes.length&&expenses.length&&top){const left=income-spent;const difference=Number(q.match(/(?:rent|extra|cost)\s*[^\d]{0,15}(\d+(?:\.\d+)?)/i)?.[1]);
 rec={problem:'Recorded spending reduces the cash available this month.',impact:fmt(left)+' remains after recorded expenses.',action:'Review '+top[0]+', your largest spending category, and model a 10% reduction.',savings:fmt(top[1]*.1)+' per month if that reduction is feasible.',assumptions:'Current-month entries only. Future bills, taxes, and irregular costs can change the result.'};
 if(/rent|car|apartment/i.test(q)){rec.action=difference?'An extra monthly cost of '+fmt(difference)+' would leave '+fmt(left-difference)+'. Check upcoming bills.':'Enter the extra monthly cost to compare it with your available cash.';rec.savings=difference?'Keeping your current arrangement avoids '+fmt(difference)+' in monthly spending.':'No estimate without a cost difference.';}
 if(/goal/i.test(q)&&can('goals')){const g=tables.savings_goals?.find(g=>g.currency===currency);if(g){const rem=Math.max(0,Number(g.target_amount)-Number(g.saved_amount));rec.action='For '+g.name+', review the remaining '+fmt(rem)+' against the target date.';rec.savings=left>0?'Saving half of current headroom models '+Math.ceil(rem/(left/2))+' months to this goal.':'Current cash flow does not fund this target.';}}
 }
 return {id:crypto.randomUUID(),question:q,recommendation:rec,provider:'rules',explanation:''};
}

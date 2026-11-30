'use client'
import {useEffect,useState} from 'react'
import {PageHeader,Card,Button,Field} from '@/components/ui'
import {Candles} from '@/components/venue-candles'
import {MarketChart} from '@/components/market-chart'
import {InstrumentDesk} from '@/components/instrument-desk'
import {api} from '../shared'
import {mergeCandles,useLiveCandles,type Candle as Bar} from './live'
type Score={name:string;side:string|null;samples:number;mean_bps:number|null}
type Position={id:string;side:string;entry:number|string;units:number;exit_price:number|string|null;opened_at:string}
type Desk={pair:string;bars:Bar[];checked:string;blocked:string[];events:{at:string;title:string;currency:string}[];scores:Score[];selected:Score|null;positions:Position[]}
const stamp=(time:string|number)=>new Date(time).toLocaleString()
function Panel({pair}:{pair:string}){
 const [desk,setDesk]=useState<Desk|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[version,setVersion]=useState(0),[busy,setBusy]=useState(false),[units,setUnits]=useState('100')
 useEffect(()=>{let active=true,timer:ReturnType<typeof setTimeout>;async function load(){try{const data=await api<Desk>('fx?pair='+pair);if(active){setDesk(data);setError('')}}catch(e){if(active){setDesk(null);setError(e instanceof Error?e.message:'Feed unavailable.')}}finally{if(active)timer=setTimeout(load,15000)}}void load();return()=>{active=false;clearTimeout(timer)}},[pair,version])
 async function order(id?:string){setBusy(true);setNotice('');try{if(id)await api('fx/close/'+id,{});else await api('fx/open',{pair,units:Number(units),side:desk?.selected?.side,strategy:desk?.selected?.name});setNotice(id?'Paper position closed.':'Paper position opened.')}catch(e){setNotice(e instanceof Error?e.message:'Order failed.')}finally{setBusy(false);setVersion(v=>v+1)}}
 const [history,setHistory]=useState(false)
 const stream=useLiveCandles(pair,!!desk)
 if(!desk)return <p role="status">{error||'Loading FX desk…'} {error&&<a className="text-link" href="/tools/billing">View plans →</a>}</p>
 const bars=mergeCandles(desk.bars,stream.bars),latest=bars[bars.length-1],opened=desk.positions.some(p=>p.exit_price===null)
 return <><Card className="tool-box"><div className="tool-section"><h2>{pair.slice(0,3)} / {pair.slice(3)}</h2><strong>{latest.c.toFixed(5)}</strong></div><div className="chart-markets"><button aria-pressed={!history} onClick={()=>setHistory(false)}>5-minute strategy chart</button><button aria-pressed={history} onClick={()=>setHistory(true)}>Explore timeframes and history</button></div>{history?<MarketChart initialSymbol={'KRAKEN:'+pair} showMarkets={false} lockSymbol/>:<Candles bars={bars}/>}<small>Strategy feed · Kraken spot FX · 5-minute candles · {stream.status} · risk checks updated {stamp(desk.checked)}</small></Card>
 <Card className="tool-box"><h2>News and market status</h2>{desk.blocked.length?desk.blocked.map(r=><p className="tool-info" key={r}>{r}</p>):<p>Scheduled news check passed for both currencies. Unscheduled announcements can still occur.</p>}{desk.events.map((e,i)=><p key={i}>{stamp(e.at)} · {e.currency} · {e.title}</p>)}<a className="text-link" href="https://www.forexfactory.com/calendar" target="_blank" rel="noreferrer">Economic calendar ↗</a></Card>
 <Card className="tool-box"><h2>Strategy comparison</h2><p>Plonora tests sweep-and-reclaim, three-candle gaps, 20-bar breakouts and trend pullbacks. These last two rules are the desk’s structure and key-level interpretation of SK.</p><div className="company-table"><table><thead><tr>{['Setup','Current signal','Past signals','Mean next-bar return'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{desk.scores.map(s=><tr key={s.name}><td>{s.name}</td><td>{s.side||'—'}</td><td>{s.samples}</td><td>{s.mean_bps===null?'—':s.mean_bps+' bps'}</td></tr>)}</tbody></table></div><p>Ranks active setups by historical mean return after a modeled 2-basis-point round-trip cost. Requires at least ten past signals and a positive mean. This short historical comparison does not establish future performance.</p></Card>
 <Card className="tool-box"><h2>Paper trading</h2><p>{desk.selected?desk.selected.name+' · '+desk.selected.side:'No setup qualifies on the last closed candle.'} Simulated fills use the server’s checked venue price. No broker orders are sent.</p>
 <Field label={'Practice units ('+pair.slice(0,3)+')'}><input type="number" value={units} min="1" max="10000" step="1" onChange={e=>setUnits(e.target.value)}/></Field><Button disabled={busy||opened||!!desk.blocked.length||!desk.selected||!Number.isInteger(Number(units))||Number(units)<1||Number(units)>10000} onClick={()=>void order()}>Open paper position</Button><p role="status">{notice}</p>
 {desk.positions.map(p=><div key={p.id} className="tool-section"><span>{p.side} · {p.units} units at {Number(p.entry).toFixed(5)} · {stamp(p.opened_at)}</span>{p.exit_price===null?<Button disabled={busy||!!desk.blocked.length} variant="outline" onClick={()=>void order(p.id)}>Close paper position</Button>:<strong>Closed · gross P/L {((Number(p.exit_price)-Number(p.entry))*p.units*(p.side==='Long'?1:-1)).toFixed(2)} {pair.slice(3)}</strong>}</div>)}</Card></>
}
export default function FX(){return <InstrumentDesk market="Forex" renderPractice={pair=><Panel key={pair} pair={pair}/>}/>}

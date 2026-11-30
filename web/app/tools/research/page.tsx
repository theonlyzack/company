'use client'
import {useState} from 'react'
import {Card,Field,PageHeader} from '@/components/ui'
import {Feedback,Surface,useTool} from '../shared'
type Period={end:string;revenue:number;income:number|null;eps:number|null;filed:string;filing:string}
type Report={symbol:string;name:string;source:string;periods:Period[]}
const compact=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2})
const percent=(n:number)=>new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:1}).format(n)
function Analysis({symbol}:{symbol:string}){
 const t=useTool<Report>('company/research?symbol='+symbol,()=>{throw Error('Sign in to use stock research.')})
 const [price,setPrice]=useState('')
 const report=t.data,current=report?.periods[0],prior=report?.periods[1]
 return <><Feedback error={t.error} loaded={!!report} reload={t.reload}/>{t.error&&<a className="text-link" href="/tools/billing">Manage membership →</a>}
 {report&&current&&<><Card className="tool-box company-feature"><small>{report.symbol} · FY ended {current.end}</small><h2>{report.name}</h2><p>{prior&&prior.revenue>0?'Annual revenue changed by '+percent(current.revenue/prior.revenue-1)+' from the previous reported year. ':''}{current.income!==null&&current.revenue>0?'Net income was '+percent(current.income/current.revenue)+' of sales.':''}</p><a href={current.filing} target="_blank" rel="noreferrer">Read the annual filing ↗</a></Card>
 <Card className="tool-box"><h2>Annual performance</h2><div className="company-table"><table><thead><tr>{['Fiscal year end','Sales','Net income','Diluted EPS','Source filing'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{report.periods.map(p=><tr key={p.end}><td>{p.end}</td><td>{compact.format(p.revenue)}</td><td>{p.income===null?'Unavailable':compact.format(p.income)}</td><td>{p.eps===null?'Unavailable':'$'+p.eps.toFixed(2)}</td><td><a href={p.filing} target="_blank" rel="noreferrer">{p.filed} ↗</a></td></tr>)}</tbody></table></div></Card>
 <Card className="tool-box"><h2>Price-to-earnings calculator</h2><Field label="Share price from your broker (USD)"><input type="number" min="0.01" step=".01" value={price} onChange={e=>setPrice(e.target.value)}/></Field>{Number(price)>0&&<strong>{current.eps&&current.eps>0?(Number(price)/current.eps).toFixed(1)+'× last reported annual earnings':'A positive annual EPS is required.'}</strong>}<p>Uses diluted earnings from the fiscal year above. Compare with similar businesses and read the filing’s risk factors before making an investment decision.</p><a className="text-link" href={report.source}>SEC company facts ↗</a></Card></>}</>
}
export default function Research(){
 const [symbol,setSymbol]=useState('AAPL')
 return <Surface><PageHeader eyebrow="Company workspace" title="Stock research" description="Explore sales, profitability and valuation using financial results companies filed with the U.S. SEC."/><Field label="Company"><select value={symbol} onChange={e=>setSymbol(e.target.value)}>{Object.entries({AAPL:'Apple',MSFT:'Microsoft',NVDA:'NVIDIA',GOOGL:'Alphabet',AMZN:'Amazon'}).map(([s,n])=><option key={s} value={s}>{n} · {s}</option>)}</select></Field><Analysis key={symbol} symbol={symbol}/></Surface>
}

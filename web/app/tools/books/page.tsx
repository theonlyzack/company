'use client'
import {useState} from 'react'
import {Card,PageHeader,Button,Field} from '@/components/ui'
import {cash} from '@/lib/finance'
import {api,Feedback,Surface,useTool} from '../shared'

type Entry={reference:string;booked:string;description:string;currency:string;amount:number|string;account:string}
type Books={entries:Entry[];accounts:string[];documents:{number:string;party:string;kind:string;due:string;currency:string;total:number;status:string}[]}
const expenses=['Rent','Payroll','Software','Supplies','Bank fees','Other expense']
const header='reference,date,description,amount,currency'
export default function CompanyBooks(){
 const t=useTool<Books>('company/books',()=>({entries:[],accounts:[],documents:[]}))
 const [statement,setStatement]=useState(''),[message,setMessage]=useState(''),[month,setMonth]=useState(''),[currency,setCurrency]=useState(''),[opening,setOpening]=useState(''),[closing,setClosing]=useState('')
 const all=t.data?.entries||[],currencies=[...new Set(all.map(r=>r.currency))].sort(),unit=currency||currencies[0]||'USD'
 const entries=all.filter(r=>r.currency===unit&&r.booked.startsWith(month))
 const total=(rows:Entry[])=>rows.reduce((sum,r)=>sum+Math.round(Number(r.amount)*100),0)/100
 const sales=total(entries.filter(r=>r.account==='Sales')),cost=-total(entries.filter(r=>expenses.includes(r.account)))
 const pending=entries.filter(r=>r.account==='Review').length
 async function upload(){await t.run(async()=>{const r=await api<{added:number;duplicates:number}>('company/import',{csv_text:statement});setMessage(r.added+' added · '+r.duplicates+' already recorded');setStatement('')})}
 return <Surface><PageHeader eyebrow="Company workspace" title="Company books" description="Turn bank statement entries into a balanced cash journal and a cash-basis income statement."/>
 <Feedback loaded={!!t.data} error={t.error} reload={t.reload}/>{!t.data&&t.error&&<a className="text-link" href="/tools/billing">View company membership →</a>}
 {t.data&&<><Card className="tool-box"><h2>Import a bank statement</h2><p>Use a unique bank reference per transaction. Enter receipts as positive amounts and payments as negative amounts. Unrecognized descriptions go to review.</p><Field label="Statement CSV (up to 12 KB)"><input type="file" accept=".csv,text/csv" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>12000){setMessage('Split the file into smaller batches.');return}setStatement(await f.text());setMessage('')}}}/></Field>
 <Field label="Statement rows"><textarea rows={4} placeholder={header+'\nBANK-001,2026-11-01,Invoice payment,100.00,USD'} value={statement} onChange={e=>setStatement(e.target.value)}/></Field><Button disabled={!statement.trim()||t.busy} onClick={()=>void upload()}>Import and post entries</Button><p role="status">{message}</p></Card>
 <div className="tool-options"><Field label="Currency"><select value={unit} onChange={e=>setCurrency(e.target.value)}>{(currencies.length?currencies:[unit]).map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Reporting month (blank for all dates)"><input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></Field></div>
 <div className="company-metrics">{[['Sales',sales],['Expenses',cost],['Cash-basis profit',sales-cost]].map(([k,v])=><Card key={k}><small>{k}</small><h2>{cash(Number(v),unit)}</h2></Card>)}</div>
 <Card className="tool-box"><h2>Bank reconciliation</h2><p>Net cash movement {cash(total(entries),unit)}. Enter the bank balances for the selected dates to check the difference.</p><div className="tool-options"><Field label="Opening balance"><input type="number" step=".01" value={opening} onChange={e=>setOpening(e.target.value)}/></Field><Field label="Closing balance"><input type="number" step=".01" value={closing} onChange={e=>setClosing(e.target.value)}/></Field></div>{opening&&closing&&<strong>Unreconciled difference {cash(Number(closing)-Number(opening)-total(entries),unit)}</strong>}</Card>
 <Card className="tool-box"><h2>Invoices and bills</h2><p>Track receivables and payables. A bank entry with the same reference, currency and signed amount marks the document paid automatically.</p>
 <form className="tool-stack" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const fields=Object.fromEntries(new FormData(form));void t.run(async()=>{await api('company/documents',fields);form.reset()})}}>
 <div className="grid-two"><Field label="Document type"><select name="kind"><option value="invoice">Customer invoice</option><option value="bill">Supplier bill</option></select></Field><Field label="Document number"><input required name="number" maxLength={100}/></Field>
 <Field label="Customer or supplier"><input required name="party" maxLength={150}/></Field><Field label="Bank reference"><input required name="bank_reference" maxLength={100}/></Field>
 <Field label="Total"><input required name="total" type="number" min=".01" step=".01"/></Field><Field label="Currency"><input required name="currency" defaultValue={unit} pattern="[A-Z]{3}" maxLength={3}/></Field><Field label="Due date"><input required type="date" name="due"/></Field></div><Button disabled={t.busy}>Record document</Button></form>
 {t.data.documents.length>0&&<div className="company-table"><table><thead><tr>{['Document','Party','Due date','Total','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{t.data.documents.map(d=><tr key={d.number}><td>{d.kind} {d.number}</td><td>{d.party}</td><td>{d.due}</td><td>{cash(Number(d.total),d.currency)}</td><td>{d.status}</td></tr>)}</tbody></table></div>}</Card>
 <Card className="tool-box"><h2>Double-entry journal</h2><p>{pending} awaiting classification. Profit excludes entries under review, transfers, loans and owner equity.</p>{!entries.length?<p>No statement entries for this period.</p>:<div className="company-table"><table><thead><tr>{['Date / reference','Description','Debit','Credit','Amount','Classification'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{entries.map(r=><tr key={r.reference}><td>{r.booked}<br/>{r.reference}</td><td>{r.description}</td><td>{Number(r.amount)>0?'Cash':r.account}</td><td>{Number(r.amount)>0?r.account:'Cash'}</td><td>{cash(Math.abs(Number(r.amount)),unit)}</td><td><select aria-label={'Account for '+r.reference} value={r.account} disabled={t.busy} onChange={e=>{const account=e.target.value;void t.run(()=>api('company/classify',{reference:r.reference,account}))}}>{t.data?.accounts.map(a=><option key={a}>{a}</option>)}</select></td></tr>)}</tbody></table></div>}</Card></>}</Surface>
}

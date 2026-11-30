import assert from 'node:assert/strict';

// Exercised only with the disposable account created by local-stack.mjs.
export async function checkWorkspace(visit) {
  const body=async (url,payload)=>{
    const res=await visit(url,payload);
    const data=await res.json();
    assert.ok(res.ok,url+' HTTP '+res.status+' '+(data.error||data.detail||''));
    return data;
  };
  const read=()=>body('/api/finance/state');
  const create=(table,values)=>body('/api/finance/records',{operation:'create',table,values});
  const today=new Date().toISOString().slice(0,10), month=today.slice(0,7)+'-01';
  const task=(await create('work_tasks',{title:'Prepare weekly update',project:'Operations',priority:'High',scheduled_on:today,start_time:'10:00'})).record;
  assert.ok((await read()).tables.work_tasks.some(row=>row.id===task.id&&!row.completed));
  await body('/api/finance/records',{table:'work_tasks',operation:'update',id:task.id,values:{completed:true,notes:'Sent'}});
  assert.ok((await read()).tables.work_tasks.some(row=>row.id===task.id&&row.completed&&row.notes==='Sent'));
  await body('/api/finance/records',{table:'work_tasks',operation:'delete',id:task.id});
  assert.ok(!(await read()).tables.work_tasks.some(row=>row.id===task.id));
  const pricing=await body('/api/plans');
  const premium=pricing.plans.find(plan=>plan.code==='premium');
  assert.equal(Number(premium.monthly_price),7.99);
  assert.equal(Number(premium.yearly_price),89.99);
  assert.equal((await visit('/api/tools/fx?pair=EURUSD')).status,403);
  if(process.env.FOLIO_TEST_FX==='1'){
    await body('/api/tools/billing',{plan:'pro',billing_interval:'monthly'});
    const directory=await body('/api/tools/fx/instruments');
    assert.ok(directory.forex.includes('EURUSD') && directory.crypto.includes('BTC/USD'));
    const view=await body('/api/tools/fx?pair=EURUSD');
    assert.ok(view.bars.length>20 && view.scores.length===4);
    if(view.blocked.length) assert.equal((await visit('/api/tools/fx/open',{pair:'EURUSD',units:1,strategy:'ICT liquidity sweep',side:'Long'})).status,409);
    await body('/api/tools/billing',{plan:'free',billing_interval:'monthly'});
  }
  if(process.env.FOLIO_TEST_STRATEGY==='1'){
    assert.equal((await visit('/api/tools/fx/strategy?symbol=OANDA%3AXAUUSD')).status,403);
    await body('/api/tools/billing',{plan:'pro',billing_interval:'monthly'});
    for(const symbol of ['OANDA:XAUUSD','COMEX:GC1!','KRAKEN:BTCUSD']){
      const r=await body('/api/tools/fx/strategy?interval=1D&symbol='+encodeURIComponent(symbol));
      assert.equal(r.rules.length,3);
      assert.ok(r.opportunity.checked_at && r.opportunity.reason);
      assert.ok(['qualified','watch','wait','invalidated','blocked'].includes(r.opportunity.state));
      if(r.opportunity.state==='qualified')assert.ok(r.opportunity.screen.passed && r.opportunity.entry_quote>0 && r.opportunity.gross_rr>=2);
      assert.ok(r.as_of && r.rules.every(x=>['Bullish','Bearish','Neutral'].includes(x.signal)));
    }
    await body('/api/tools/billing',{plan:'free',billing_interval:'monthly'});
  }
  const company=pricing.plans.find(p=>p.code==='company');
  assert.equal(Number(company.monthly_price),199.99);
  assert.equal(Number(company.yearly_price),1919.90);
  assert.equal((await visit('/api/tools/company/books')).status,403);
  for(const interval of ['monthly','yearly']){
    await body('/api/tools/billing',{plan:'company',billing_interval:interval});
    assert.equal((await body('/api/tools/billing')).billing_interval,interval);
  }
  const csv_text='reference,date,description,amount,currency\nJ001,2026-11-01,Invoice payment,1250,USD\nJ002,2026-11-02,Software hosting,-50,USD';
  assert.equal((await body('/api/tools/company/import',{csv_text})).added,2);
  assert.equal((await body('/api/tools/company/import',{csv_text})).duplicates,2);
  assert.equal((await visit('/api/tools/company/import',{csv_text:csv_text.replace('1250','888')})).status,409);
  await body('/api/tools/company/documents',{kind:'invoice',party:'Example customer',number:'I-001',bank_reference:'J001',total:'1250',currency:'USD',due:'2026-11-01'});
  const books=await body('/api/tools/company/books');
  assert.equal(books.documents[0].status,'Paid');
  assert.equal(books.entries.find(r=>r.reference==='J002').account,'Software');
  await body('/api/tools/company/classify',{reference:'J002',account:'Supplies'});
  assert.equal((await body('/api/tools/company/books')).entries.find(r=>r.reference==='J002').account,'Supplies');
  if(process.env.FOLIO_TEST_SEC==='1'){
    const stock=await body('/api/tools/company/research?symbol=AAPL');
    assert.ok(stock.periods.length>=2 && stock.periods[0].revenue>0);
  }
  for (const interval of ['yearly','monthly']) {
    await body('/api/tools/billing',{plan:'premium',billing_interval:interval});
    const billing=await body('/api/tools/billing');
    assert.equal(billing.billing_interval,interval);
    assert.equal(billing.plan.code,'premium');
  }
  assert.equal((await visit('/api/tools/billing',{plan:'pro',billing_interval:'yearly'})).status,422);
  const state=await read();
  assert.equal(state.tables.transactions.length,0);
  assert.ok(state.tables.rent_listings.some(r=>r.source_kind==='demo'));
  const salary=await create('income_sources',{name:'Test salary',amount:4000,frequency:'monthly',currency:'MAD'});
  const purchase=await create('transactions',{name:'Test groceries',category:'Groceries',occurred_on:today,amount:480,recurring:false,currency:'MAD'});
  await create('budgets',{category:'Groceries',amount:500,month,currency:'MAD'});
  const goal=await create('savings_goals',{name:'Test reserve',target_amount:5000,saved_amount:1500,target_date:'2030-12-01',currency:'MAD'});
  await create('savings_rules',{name:'Monthly reserve',goal_id:goal.record.id,monthly_amount:150,enabled:true});
  await body('/api/finance/records',{table:'income_sources',operation:'update',id:salary.record.id,values:{amount:4100}});
  const fresh=await read();
  assert.equal(Number(fresh.tables.income_sources[0].amount),4100);
  assert.equal((await visit('/api/finance/records',{table:'transactions',operation:'update',id:purchase.record.id,values:{user_id:'unauthorized'}})).status,400);
  const listing=state.tables.rent_listings[0], product=state.tables.shopping_products[0], asset=state.tables.market_assets[0];
  await create('listing_favorites',{listing_key:listing.listing_key});
  await create('shopping_items',{product_key:product.product_key,checked:false,quantity:2});
  await create('watchlist_items',{symbol:asset.symbol});
  await create('portfolio_holdings',{symbol:asset.symbol,unit_cost:45,quantity:2,currency:asset.currency,purchased_on:today});
  assert.equal((await visit('/api/tools/assistant',{question:'How much can I spend?'})).status,403);
  await body('/api/tools/assistant/permissions',{scopes:['income','expenses','goals','budgets'],external_model:false});
  const ai=await body('/api/tools/assistant',{question:'How much can I spend this month?'});
  assert.equal(ai.provider,'rules');
  assert.ok(ai.recommendation);
  await body('/api/tools/automations',{kind:'budget',enabled:true});
  await body('/api/tools/notifications/refresh',{});
  const notifications=await body('/api/tools/notifications');
  assert.match(JSON.stringify(notifications),/Groceries/i);
  assert.equal((await visit('/tools/admin')).status,403);
  const exported=await body('/api/export');
  assert.equal(exported.finance.portfolio_holdings.length,1);
  assert.equal(exported.finance.savings_rules.length,1);
  assert.ok(exported.finance.audit_logs.length>=5);
  await body('/api/finance/records',{table:'transactions',operation:'delete',id:purchase.record.id});
  assert.equal((await read()).tables.transactions.length,0);
  console.log('Workspace integration passed for financial records, demo catalogs, assistant permissions, alerts, export and admin isolation.');
}

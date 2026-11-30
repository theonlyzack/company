// Rounded once per monthly income source. No cross-currency conversions or invented returns.
export function monthlyReport(month,currency,tables) {
  const cents=n=>Math.round(Number(n)*100);
  const factors={monthly:1,weekly:52/12,biweekly:26/12,annual:1/12};
  const sources=tables.income_sources.filter(row=>row.currency===currency);
  const entries=tables.transactions.filter(row=>row.currency===currency && row.occurred_on.startsWith(month));
  const categories=new Map();
  for(const entry of entries) categories.set(entry.category,(categories.get(entry.category)||0)+cents(entry.amount));
  const income=sources.reduce((sum,row)=>sum+Math.round(cents(row.amount)*factors[row.frequency]),0)/100;
  const spending=entries.reduce((sum,row)=>sum+cents(row.amount),0)/100;
  return {
    month,currency,monthly_income_estimate:sources.length?income:null,recorded_expenses:spending,
    entry_count:entries.length,modeled_remainder:sources.length?Math.round((income-spending)*100)/100:null,
    spending_by_category:Object.fromEntries([...categories].sort((a,b)=>b[1]-a[1]).map(([key,n])=>[key,n/100])),
    budgets:tables.budgets.filter(row=>row.currency===currency && row.month.startsWith(month)).map(row=>({
      category:row.category,limit:Number(row.amount),recorded:(categories.get(row.category)||0)/100
    })),
    goals_as_of_export:tables.savings_goals.filter(row=>row.currency===currency).map(row=>({
      name:row.name,saved:Number(row.saved_amount),target:Number(row.target_amount),target_date:row.target_date
    })),
    assumptions:['Expenses are the entries dated in the selected month. Unrecorded expenses are unknown.',
      'Income uses current recurring sources, including for past periods. It is an estimate, not a bank balance.',
      'Goal balances are current. Other currencies are excluded.']
  };
}

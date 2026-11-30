// Only these fields can be written from the finance client. Identity comes from the verified Auth session.
const fields = {
  work_tasks:'title project notes priority scheduled_on start_time completed',
  action_approvals:'name monthly_amount goal_id',
  planning_profiles:'name currency monthly_income monthly_expenses monthly_target',
  income_sources:'name amount frequency currency',
  transactions:'name amount category occurred_on recurring currency',
  budgets:'category amount month currency',
  savings_goals:'name target_amount saved_amount target_date currency',
  savings_rules:'name goal_id monthly_amount enabled',
  housing_preferences:'city country currency max_rent min_bedrooms max_commute_minutes max_distance_km monthly_income preferred_location lifestyle',
  listing_favorites:'listing_key', shopping_items:'product_key quantity checked',
  product_favorites:'product_key',watchlist_items:'symbol',
  portfolio_holdings:'symbol quantity unit_cost currency purchased_on',
  risk_profiles:'emergency_savings monthly_essentials monthly_debt monthly_obligations currency horizon_years tolerance'
};
const catalogs = ['rent_listings','shopping_products','shopping_offers','market_assets'];
export const memberTables = Object.keys(fields);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function memberRows(db,table,userId) {
  let filter = catalogs.includes(table)?'':'&user_id=eq.'+encodeURIComponent(userId);
  const today=new Date().toISOString().slice(0,10);
  if(table==='rent_listings') filter+='&feed_active=eq.true&or=(available_until.is.null,available_until.gte.'+today+')';
  if(table==='shopping_offers') filter+='&or=(product_key.not.like.off%3A*,as_of.gte.'+new Date(Date.now()-14*86400000).toISOString().slice(0,10)+')';
  const order = 'order=id.asc';
  const all = [];
  // Accept a server-side row limit lower than our preferred page size.
  for (;;) {
    const rows=await db('/rest/v1/'+table+'?select=*&'+order+filter+'&limit=500&offset='+all.length);
    if (!rows.length) return all;
    all.push(...rows);
    if (rows.length===500) continue;
    const probe=await db('/rest/v1/'+table+'?select=id&'+order+filter+'&limit=1&offset='+all.length);
    if (!probe.length) return all;
  }
}

export async function financeState(db,userId) {
  const entries=await Promise.all([...memberTables,...catalogs].map(async table=>[table,await memberRows(db,table,userId)]));
  return Object.fromEntries(entries);
}

export async function changeRecord(db,userId,body,fail) {
  const {table,operation,id,values={}}=body;
  fail(Object.hasOwn(fields,table) && ['create','update','delete'].includes(operation),'Unknown financial record operation.');
  fail(table!=='action_approvals' || operation==='create','Use the proposal review controls.');
  fail(operation==='create' || (typeof id==='string' && uuid.test(id)),'Choose a valid record.');
  fail(values && typeof values==='object' && !Array.isArray(values),'Enter valid record values.');
  const allowed = fields[table].split(' ');
  fail(Object.keys(values).every(key=>allowed.includes(key)),'This field cannot be changed.');
  fail(operation==='delete' || Object.keys(values).length>0,'Enter at least one field.');
  const path='/rest/v1/'+table+(operation==='create'?'':'?id=eq.'+id+'&user_id=eq.'+encodeURIComponent(userId));
  const rows=await db(path,{method:{create:'POST',update:'PATCH',delete:'DELETE'}[operation],prefer:'return=representation',data:operation==='delete'?undefined:operation==='create'?{...values,user_id:userId}:values});
  fail(rows.length===1,'Record unavailable. Refresh the page and try again.',404);
  return {ok:true,record:rows[0]};
}

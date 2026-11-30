// Read-only checks against the actual deployment and Stripe account.
const env = process.env;
const issues = [];
const check = (condition, message) => { if (!condition) issues.push(message); };
function publicOrigin(value) {
  try {
    const url = new URL(value);
    return value === url.origin && url.protocol === 'https:' &&
      !['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !url.hostname.endsWith('.localhost');
  } catch { return false; }
}
async function get(url, headers = {}) {
  const response = await fetch(url, {headers, redirect:'error', signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error();
  return response.json();
}
check(publicOrigin(env.APP_ORIGIN), 'Set APP_ORIGIN to the deployed HTTPS origin.');
check(publicOrigin(env.SUPABASE_URL), 'Set SUPABASE_URL to the hosted HTTPS project origin.');
check(env.NODE_ENV === 'production', 'Set NODE_ENV to production.');
check(Boolean(env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SECRET_KEY), 'Supply the server-side Supabase settings.');
check((env.FOLIO_SERVICE_KEY || '').length >= 32 && env.FOLIO_DATABASE_URL, 'Supply the private service key and database connection.');
check(env.FOLIO_BILLING_MODE === 'stripe' && /^sk_live_/.test(env.STRIPE_SECRET_KEY || '') &&
  /^whsec_/.test(env.STRIPE_WEBHOOK_SECRET || ''), 'Configure live Stripe billing and its webhook signing secret.');
if (publicOrigin(env.APP_ORIGIN)) {
  try {
    const settings = await get(env.APP_ORIGIN + '/api/config');
    check(settings.configured && !settings.development, 'Check production authentication settings on the gateway.');
    for (const provider of ['apple','google']) check(settings.providers?.[provider], 'Enable and verify ' + provider + ' OAuth.');
    const news = await get(env.APP_ORIGIN + '/api/news');
    check(news.articles?.length && news.sources?.some(s => s.status === 'current'), 'Check the production news service.');
    const {plans} = await get(env.APP_ORIGIN + '/api/plans');
    const used = new Set();
    for (const plan of plans.filter(p => p.code !== 'free')) {
      for (const interval of ['monthly','yearly']) {
        if (plan[interval + '_price'] == null) continue;
        const key = 'STRIPE_PRICE_' + plan.code.toUpperCase() + '_' + interval.toUpperCase();
        const id = env[key];
        check(/^price_[a-zA-Z0-9]+$/.test(id || '') && !used.has(id), 'Supply a unique price ID for ' + key + '.');
        used.add(id);
        if (!id || !env.STRIPE_SECRET_KEY) continue;
        try {
          const price = await get('https://api.stripe.com/v1/prices/' + encodeURIComponent(id),
            {Authorization:'Bearer ' + env.STRIPE_SECRET_KEY});
          check(price.active && price.livemode && price.currency === plan.currency.toLowerCase() &&
            price.unit_amount === Math.round(Number(plan[interval+'_price']) * 100) &&
            price.recurring?.interval_count === 1 && price.recurring.interval === (interval === 'monthly' ? 'month' : 'year'),
            'Match the live recurring amount, interval and currency for ' + key + '.');
        } catch { issues.push('Could not verify the live Stripe price for ' + key + '.'); }
      }
    }
  } catch { issues.push('Could not read the public configuration, news or plan catalog on the deployed gateway.'); }
}
for (const message of issues) console.error('• ' + message);
if (issues.length) process.exitCode = 1;
else console.log('Production gateway, OAuth settings, news and live price checks passed.');

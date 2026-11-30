begin;

create domain public.folio_market_currency as text check (value ~ '^[A-Z]{3}$');
create domain public.folio_market_amount as numeric(18,4) check (value >= 0 and value <> 'NaN'::numeric);
create domain public.folio_market_source as text check (value in ('demo','partner','imported','verified'));

-- Ordered, dated observations make the bounds of each historical chart explicit.
create function public.folio_valid_price_series(series jsonb, as_of date) returns boolean
language plpgsql immutable strict set search_path = '' as $$
declare item jsonb; point_date date; last_date date;
begin
  if jsonb_typeof(series) <> 'array' or jsonb_array_length(series) > 1000 then return false; end if;
  for item in select jsonb_array_elements(series) loop
    if jsonb_typeof(item) <> 'object' or not (item ? 'price' and item ? 'date')
       or jsonb_typeof(item->'price') <> 'number' or (item->>'price')::numeric < 0
       or jsonb_typeof(item->'date') <> 'string' or item->>'date' !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
    point_date := (item->>'date')::date;
    if point_date > as_of or point_date <= last_date then return false; end if;
    last_date := point_date;
  end loop;
  return true;
exception when invalid_datetime_format or datetime_field_overflow then return false;
end;
$$;

create table public.rent_listings (
  id uuid primary key default gen_random_uuid(),
  listing_key text not null unique check(length(listing_key) between 1 and 100),
  title text not null check(length(title) between 1 and 120), country text not null check(country ~ '^[A-Z]{2}$'),
  city text not null check(length(city) between 1 and 100), neighborhood text not null check(length(neighborhood) between 1 and 120),
  bedrooms smallint not null check(bedrooms between 0 and 30), monthly_rent public.folio_market_amount not null,
  currency public.folio_market_currency not null, utilities public.folio_market_amount, transport public.folio_market_amount,
  commute_minutes integer check(commute_minutes between 0 and 1440), distance_km numeric(8,2) check(distance_km between 0 and 50000),
  latitude numeric(9,6) check(latitude between -90 and 90), longitude numeric(9,6) check(longitude between -180 and 180),
  lifestyle text[] not null default '{}' check(cardinality(lifestyle) <= 16), source_kind public.folio_market_source not null,
  source_name text not null check(length(source_name) between 1 and 140), source_url text, as_of date not null,
  check ((latitude is null) = (longitude is null)),
  check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  check (source_kind='demo' or source_url is not null)
);
create index rent_listings_region on public.rent_listings(country,city,currency,monthly_rent);
create table public.shopping_products (
  id uuid primary key default gen_random_uuid(), product_key text unique not null check(length(product_key) between 1 and 100),
  name text not null check(length(name) between 1 and 140),
  category text not null check(category in ('Groceries','Clothing','Electronics','Home products','Personal care','Transportation','Everyday essentials')),
  unit text not null check(length(unit) between 1 and 70),
  comparison_group text not null check(length(comparison_group) between 1 and 80)
);
create table public.shopping_offers (
  id uuid primary key default gen_random_uuid(),
  product_key text not null references public.shopping_products(product_key) on update cascade on delete cascade,
  store text not null check(length(store) between 1 and 100), price public.folio_market_amount not null,
  currency public.folio_market_currency not null, regular_price public.folio_market_amount check(regular_price >= price),
  source_kind public.folio_market_source not null, source_name text not null check(length(source_name) between 1 and 140),
  source_url text, as_of date not null, expires_on date check(expires_on >= as_of),
  price_history jsonb not null default '[]' check(public.folio_valid_price_series(price_history,as_of)),
  check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  check (source_kind='demo' or source_url is not null)
);
create index shopping_offers_comparison on public.shopping_offers(product_key,currency,price);
create table public.market_assets (
  id uuid primary key default gen_random_uuid(), symbol text not null unique check(symbol ~ '^[A-Z0-9._/-]{1,20}$'),
  name text not null check(length(name) between 1 and 140),
  asset_class text not null check(asset_class in ('Stock','ETF','Forex','Gold','Crypto')),
  price public.folio_market_amount not null check(price>0), currency public.folio_market_currency not null,
  description text not null check(length(description) between 1 and 1500), risk_note text not null check(length(risk_note) between 1 and 1500),
  source_kind public.folio_market_source not null, source_name text not null check(length(source_name) between 1 and 140),
  source_url text, as_of date not null, history jsonb not null default '[]' check(public.folio_valid_price_series(history,as_of)),
  check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  check (source_kind='demo' or source_url is not null)
);
create table public.housing_preferences (
  id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
  country text not null check(country ~ '^[A-Z]{2}$'), city text not null check(length(city) between 1 and 100),
  currency public.folio_market_currency not null, max_rent public.folio_market_amount, monthly_income public.folio_market_amount,
  min_bedrooms smallint not null default 0 check(min_bedrooms between 0 and 30),
  max_commute_minutes integer check(max_commute_minutes between 0 and 1440), max_distance_km numeric(8,2) check(max_distance_km between 0 and 50000),
  preferred_location text check(length(preferred_location)<=120), lifestyle text[] not null default '{}' check(cardinality(lifestyle)<=16)
);
create table public.listing_favorites (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  listing_key text not null references public.rent_listings(listing_key) on update cascade on delete cascade, unique(user_id,listing_key)
);
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  product_key text not null references public.shopping_products(product_key) on update cascade on delete cascade,
  quantity integer not null default 1 check(quantity between 1 and 999), checked boolean not null default false, unique(user_id,product_key)
);
create table public.product_favorites (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  product_key text not null references public.shopping_products(product_key) on update cascade on delete cascade, unique(user_id,product_key)
);
create table public.watchlist_items (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null references public.market_assets(symbol) on update cascade on delete cascade, unique(user_id,symbol)
);
create table public.portfolio_holdings (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null references public.market_assets(symbol) on update cascade on delete restrict,
  quantity numeric(18,8) not null check(quantity>0 and quantity <> 'NaN'::numeric), unit_cost public.folio_market_amount not null,
  currency public.folio_market_currency not null, purchased_on date not null
);
create index portfolio_holdings_owner on public.portfolio_holdings(user_id,symbol);
create table public.risk_profiles (
  id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
  currency public.folio_market_currency not null, emergency_savings public.folio_market_amount not null,
  monthly_essentials public.folio_market_amount not null check(monthly_essentials>0), monthly_debt public.folio_market_amount not null,
  monthly_obligations public.folio_market_amount not null, horizon_years numeric(5,1) not null check(horizon_years between 0 and 100),
  tolerance text not null check(tolerance in ('Low','Moderate','High'))
);

create function public.folio_market_touch() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at := statement_timestamp(); new.created_at := old.created_at; return new; end;
$$;
revoke all on function public.folio_market_touch() from public;
do $$
declare t text; catalog boolean; writable text;
  admin_predicate constant text := '(nullif(current_setting(''request.jwt.claims'',true),'''')::jsonb->''app_metadata''->>''role'') = ''admin''';
begin
  foreach t in array array['rent_listings','shopping_products','shopping_offers','market_assets','housing_preferences','listing_favorites','shopping_items','product_favorites','watchlist_items','portfolio_holdings','risk_profiles'] loop
    catalog := t in ('rent_listings','shopping_products','shopping_offers','market_assets');
    select string_agg(quote_ident(column_name), ', ') into writable from information_schema.columns where table_schema='public' and table_name=t and column_name not in ('id','user_id');
    execute format('alter table public.%I add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now()',t);
    execute format('create trigger folio_market_timestamp before update on public.%I for each row execute function public.folio_market_touch()',t);
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,delete on public.%I to authenticated',t);
    execute format('grant update (%s), insert (%s%s) on public.%I to authenticated',writable,writable,case when catalog then '' else ',user_id' end,t);
    if catalog then
      execute format('create policy catalog_read on public.%I for select to authenticated using(true)',t);
      execute format('create policy catalog_insert on public.%I for insert to authenticated with check (%s)',t,admin_predicate);
      execute format('create policy catalog_update on public.%I for update to authenticated using (%s) with check (%s)',t,admin_predicate,admin_predicate);
      execute format('create policy catalog_delete on public.%I for delete to authenticated using (%s)',t,admin_predicate);
    else
      execute format('create policy owner_only on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
    end if;
  end loop;
end;
$$;

insert into public.rent_listings (listing_key, title, country, city, neighborhood, bedrooms, monthly_rent, utilities, transport, currency, commute_minutes, distance_km, latitude, longitude, lifestyle, source_kind, source_name, source_url, as_of, id) values
  ('demo-ma-1', 'Courtyard flat', 'MA', 'Casablanca', 'Palm Quarter', 2, 5050, 380, 160, 'MAD', 22, 6.5, 33.57, -7.59, array['Quiet','Outdoor space'], 'demo', 'Folio sample catalog', null, '2026-11-01', '8abe297b-77ed-59b2-bb02-6e849f929cdd'),
  ('demo-ma-2', 'Transit-side studio', 'MA', 'Casablanca', 'Station Quarter', 1, 3900, 320, 230, 'MAD', 12, 3.5, 33.579, -7.582, array['Transit','Walkable'], 'demo', 'Folio sample catalog', null, '2026-11-01', '9dc8483d-f3ea-5d8b-b83c-f3568f82ff90'),
  ('demo-ma-3', 'Light-filled apartment', 'MA', 'Casablanca', 'Central Quarter', 2, 4550, 360, 205, 'MAD', 28, 8.2, 33.588, -7.574, array['Walkable','Workspace'], 'demo', 'Folio sample catalog', null, '2026-11-01', '099543a2-e6db-52fc-a3f0-f4b67037ce78'),
  ('demo-gb-1', 'Canal-side apartment', 'GB', 'Manchester', 'Canal Quarter', 2, 1180, 165, 82, 'GBP', 18, 5.2, 53.48, -2.24, array['Walkable','Outdoor space'], 'demo', 'Folio sample catalog', null, '2026-11-01', 'a884234d-4e39-52a0-ac91-36a45c3870de'),
  ('demo-gb-2', 'Compact one-bedroom', 'GB', 'Manchester', 'Station Quarter', 1, 870, 140, 74, 'GBP', 14, 3.1, 53.489, -2.232, array['Transit','Workspace'], 'demo', 'Folio sample catalog', null, '2026-11-01', '24f45b3f-7917-5e9b-affd-4acaec9bb7e6'),
  ('demo-gb-3', 'Garden flat', 'GB', 'Manchester', 'Garden Quarter', 2, 1050, 145, 66, 'GBP', 27, 7.4, 53.498, -2.224, array['Quiet','Outdoor space'], 'demo', 'Folio sample catalog', null, '2026-11-01', '716b807a-3a12-54df-8fd6-637f2bbc2fca'),
  ('demo-fr-1', 'Riverside apartment', 'FR', 'Lyon', 'River Quarter', 2, 980, 98, 54, 'EUR', 16, 4.2, 45.76, 4.84, array['Walkable','Workspace'], 'demo', 'Folio sample catalog', null, '2026-11-01', 'ed8406b3-da7c-50fa-a7ba-4a1dbafa998b'),
  ('demo-fr-2', 'Bright one-bedroom', 'FR', 'Lyon', 'Station Quarter', 1, 760, 85, 59, 'EUR', 12, 3.1, 45.769, 4.848, array['Transit','Walkable'], 'demo', 'Folio sample catalog', null, '2026-11-01', 'f0855695-7c2c-52ef-9a2d-a2e94eb7f135'),
  ('demo-fr-3', 'Garden apartment', 'FR', 'Lyon', 'Garden Quarter', 2, 845, 90, 65, 'EUR', 25, 6.2, 45.778, 4.856, array['Outdoor space','Quiet'], 'demo', 'Folio sample catalog', null, '2026-11-01', '2bbeb496-c2d8-5ad0-899d-6b318fbd1c92'),
  ('demo-us-1', 'Parkside apartment', 'US', 'Chicago', 'Park Quarter', 2, 1830, 155, 80, 'USD', 22, 6.7, 41.88, -87.63, array['Outdoor space','Quiet'], 'demo', 'Folio sample catalog', null, '2026-11-01', 'bae276c2-96b7-522c-accc-596465734a55'),
  ('demo-us-2', 'Walk-up studio', 'US', 'Chicago', 'Station Quarter', 1, 1340, 125, 75, 'USD', 13, 3.9, 41.889, -87.622, array['Transit','Workspace'], 'demo', 'Folio sample catalog', null, '2026-11-01', '90596529-2ca7-50a4-bf37-55cb91899c57'),
  ('demo-us-3', 'Lake district apartment', 'US', 'Chicago', 'Lake Quarter', 2, 1550, 139, 78, 'USD', 31, 8.4, 41.898, -87.614, array['Walkable','Quiet'], 'demo', 'Folio sample catalog', null, '2026-11-01', 'df3d8bc0-f69f-586c-ba4c-c8d7102e0d68');
insert into public.shopping_products (product_key, name, category, unit, comparison_group, id) values
  ('rolled-oats', 'Rolled oats', 'Groceries', '1 kg', 'oats', '18b1e4c6-2d13-5b1d-9945-1cdd1f7f56b7'),
  ('value-oats', 'Pantry oats', 'Groceries', '1 kg', 'oats', 'ab83a71a-03e4-53e9-814e-359e42e55abb'),
  ('cotton-tee', 'Cotton T-shirt', 'Clothing', '1 shirt', 'tee', '8895bc5e-8604-528a-9698-276978120abb'),
  ('usb-c', 'Braided USB-C cable', 'Electronics', '1 m', 'cable', 'fd93025f-a621-584b-b229-738f1b5aac2b'),
  ('laundry', 'Laundry detergent', 'Home products', '20 washes', 'detergent', '4aa4271e-4daf-5b57-bcba-3b3e17d04a01'),
  ('soap', 'Gentle soap bars', 'Personal care', '3 bars', 'soap', '214d84be-2d44-5b6e-95f7-0aab1427a35c'),
  ('bus-pass', 'City transit pass', 'Transportation', '10 rides', 'transit', '00b59316-47e0-5a3e-97e6-6cf480d0d923'),
  ('tissue', 'Recycled tissue', 'Everyday essentials', '4 rolls', 'tissue', '61cde5d1-e604-5fe5-b225-eb0ba79add75');
insert into public.shopping_offers (product_key, store, price, currency, regular_price, expires_on, price_history, source_kind, source_name, source_url, as_of, id) values
  ('rolled-oats', 'Market Lane', 2.72, 'USD', 3.2, '2026-11-30', '[{"date":"2026-09-01","price":2.96},{"date":"2026-10-01","price":2.83},{"date":"2026-11-01","price":2.72}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '8a7a293d-890d-5c14-b238-6e55224649d0'),
  ('rolled-oats', 'Corner Supply', 3.2, 'USD', null, null, '[{"date":"2026-09-01","price":3.49},{"date":"2026-10-01","price":3.33},{"date":"2026-11-01","price":3.2}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '6d78a298-d029-5bde-b708-86e15c96d316'),
  ('rolled-oats', 'Market Lane', 2.45, 'EUR', 2.88, '2026-11-30', '[{"date":"2026-09-01","price":2.67},{"date":"2026-10-01","price":2.55},{"date":"2026-11-01","price":2.45}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '40833dfc-9063-5db4-937c-4b8c5aa39820'),
  ('rolled-oats', 'Corner Supply', 2.88, 'EUR', null, null, '[{"date":"2026-09-01","price":3.14},{"date":"2026-10-01","price":3.0},{"date":"2026-11-01","price":2.88}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '948fb6a1-9b17-5a7b-874d-9ed209fb7959'),
  ('rolled-oats', 'Market Lane', 23.8, 'MAD', 28.0, '2026-11-30', '[{"date":"2026-09-01","price":25.94},{"date":"2026-10-01","price":24.75},{"date":"2026-11-01","price":23.8}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '10edd3cd-f7b3-509a-b83e-b8d912ed7cd1'),
  ('rolled-oats', 'Corner Supply', 28.0, 'MAD', null, null, '[{"date":"2026-09-01","price":30.52},{"date":"2026-10-01","price":29.12},{"date":"2026-11-01","price":28.0}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '1cc1ac9c-feff-535b-8b0a-b41182a437e1'),
  ('rolled-oats', 'Market Lane', 2.18, 'GBP', 2.56, '2026-11-30', '[{"date":"2026-09-01","price":2.38},{"date":"2026-10-01","price":2.27},{"date":"2026-11-01","price":2.18}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'c233e3fe-ba49-5f82-8476-1c634fb481ea'),
  ('rolled-oats', 'Corner Supply', 2.56, 'GBP', null, null, '[{"date":"2026-09-01","price":2.79},{"date":"2026-10-01","price":2.66},{"date":"2026-11-01","price":2.56}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '83416d28-805a-5aaa-a000-ecad1daa608e'),
  ('value-oats', 'Market Lane', 2.12, 'USD', 2.5, '2026-11-30', '[{"date":"2026-09-01","price":2.31},{"date":"2026-10-01","price":2.2},{"date":"2026-11-01","price":2.12}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '5ca14a03-bd70-5f5d-acad-d7107d56d6f0'),
  ('value-oats', 'Corner Supply', 2.5, 'USD', null, null, '[{"date":"2026-09-01","price":2.73},{"date":"2026-10-01","price":2.6},{"date":"2026-11-01","price":2.5}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '559ab7ca-f191-5d0b-8ae0-f897c6edcfcc'),
  ('value-oats', 'Market Lane', 1.91, 'EUR', 2.25, '2026-11-30', '[{"date":"2026-09-01","price":2.08},{"date":"2026-10-01","price":1.99},{"date":"2026-11-01","price":1.91}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '270f0c35-45b4-5d1a-b1b2-2709658106bb'),
  ('value-oats', 'Corner Supply', 2.25, 'EUR', null, null, '[{"date":"2026-09-01","price":2.45},{"date":"2026-10-01","price":2.34},{"date":"2026-11-01","price":2.25}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '82ba6298-e65d-585d-8d46-78d4d38c524d'),
  ('value-oats', 'Market Lane', 18.59, 'MAD', 21.88, '2026-11-30', '[{"date":"2026-09-01","price":20.26},{"date":"2026-10-01","price":19.33},{"date":"2026-11-01","price":18.59}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'e6fa510e-c1a0-5729-870a-7f32b5fb5962'),
  ('value-oats', 'Corner Supply', 21.88, 'MAD', null, null, '[{"date":"2026-09-01","price":23.85},{"date":"2026-10-01","price":22.76},{"date":"2026-11-01","price":21.88}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '7e0a5e07-8b70-5f17-b949-bf87b8e4fae9'),
  ('value-oats', 'Market Lane', 1.7, 'GBP', 2.0, '2026-11-30', '[{"date":"2026-09-01","price":1.85},{"date":"2026-10-01","price":1.77},{"date":"2026-11-01","price":1.7}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'e2303a3d-8686-58c6-abd6-66570c2e04f1'),
  ('value-oats', 'Corner Supply', 2.0, 'GBP', null, null, '[{"date":"2026-09-01","price":2.18},{"date":"2026-10-01","price":2.08},{"date":"2026-11-01","price":2.0}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'b4737780-c49f-517a-b5e1-4441a85b0682'),
  ('cotton-tee', 'Market Lane', 11.9, 'USD', 14, '2026-11-30', '[{"date":"2026-09-01","price":12.97},{"date":"2026-10-01","price":12.38},{"date":"2026-11-01","price":11.9}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'f73e6b5c-176f-54ef-9e37-c61f46071486'),
  ('cotton-tee', 'Corner Supply', 14, 'USD', null, null, '[{"date":"2026-09-01","price":15.26},{"date":"2026-10-01","price":14.56},{"date":"2026-11-01","price":14}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '3d3902b9-37a0-5ef6-b5a5-7f5997bd394b'),
  ('cotton-tee', 'Market Lane', 10.71, 'EUR', 12.6, '2026-11-30', '[{"date":"2026-09-01","price":11.67},{"date":"2026-10-01","price":11.14},{"date":"2026-11-01","price":10.71}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '07c28c03-8a7d-5de4-8b54-14ba3310eac2'),
  ('cotton-tee', 'Corner Supply', 12.6, 'EUR', null, null, '[{"date":"2026-09-01","price":13.73},{"date":"2026-10-01","price":13.1},{"date":"2026-11-01","price":12.6}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'b70a972b-4de0-5382-9a47-ffdfd6c06f69'),
  ('cotton-tee', 'Market Lane', 104.12, 'MAD', 122.5, '2026-11-30', '[{"date":"2026-09-01","price":113.49},{"date":"2026-10-01","price":108.28},{"date":"2026-11-01","price":104.12}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '6fe8002d-6e1a-57b7-996f-8912d2d240fa'),
  ('cotton-tee', 'Corner Supply', 122.5, 'MAD', null, null, '[{"date":"2026-09-01","price":133.53},{"date":"2026-10-01","price":127.4},{"date":"2026-11-01","price":122.5}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '7da51cde-46d4-5837-b992-045f258e7096'),
  ('cotton-tee', 'Market Lane', 9.52, 'GBP', 11.2, '2026-11-30', '[{"date":"2026-09-01","price":10.38},{"date":"2026-10-01","price":9.9},{"date":"2026-11-01","price":9.52}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'afd5bb0a-0d1b-508c-a5a9-98a4ae1a10e2'),
  ('cotton-tee', 'Corner Supply', 11.2, 'GBP', null, null, '[{"date":"2026-09-01","price":12.21},{"date":"2026-10-01","price":11.65},{"date":"2026-11-01","price":11.2}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '6564400a-4f97-5728-9252-b86eb3bcb5a8'),
  ('usb-c', 'Market Lane', 6.8, 'USD', 8, '2026-11-30', '[{"date":"2026-09-01","price":7.41},{"date":"2026-10-01","price":7.07},{"date":"2026-11-01","price":6.8}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'db5e2be0-04e9-5e79-83af-7d5cdae074e0'),
  ('usb-c', 'Corner Supply', 8, 'USD', null, null, '[{"date":"2026-09-01","price":8.72},{"date":"2026-10-01","price":8.32},{"date":"2026-11-01","price":8}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '8857a975-0d96-5818-a1c8-3b16856c0062'),
  ('usb-c', 'Market Lane', 6.12, 'EUR', 7.2, '2026-11-30', '[{"date":"2026-09-01","price":6.67},{"date":"2026-10-01","price":6.36},{"date":"2026-11-01","price":6.12}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '49b228af-2343-5dc7-a98e-df57eeee434e'),
  ('usb-c', 'Corner Supply', 7.2, 'EUR', null, null, '[{"date":"2026-09-01","price":7.85},{"date":"2026-10-01","price":7.49},{"date":"2026-11-01","price":7.2}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'e219db0b-a6b0-594d-b21a-8d5ccdcbba9c'),
  ('usb-c', 'Market Lane', 59.5, 'MAD', 70.0, '2026-11-30', '[{"date":"2026-09-01","price":64.86},{"date":"2026-10-01","price":61.88},{"date":"2026-11-01","price":59.5}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '76c5778f-240a-5965-9956-45a1166fc540'),
  ('usb-c', 'Corner Supply', 70.0, 'MAD', null, null, '[{"date":"2026-09-01","price":76.3},{"date":"2026-10-01","price":72.8},{"date":"2026-11-01","price":70.0}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '5affc782-8959-50cb-aaff-56a26d4366f4'),
  ('usb-c', 'Market Lane', 5.44, 'GBP', 6.4, '2026-11-30', '[{"date":"2026-09-01","price":5.93},{"date":"2026-10-01","price":5.66},{"date":"2026-11-01","price":5.44}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '049b3335-e0c9-50d1-82a5-bb29990411fc'),
  ('usb-c', 'Corner Supply', 6.4, 'GBP', null, null, '[{"date":"2026-09-01","price":6.98},{"date":"2026-10-01","price":6.66},{"date":"2026-11-01","price":6.4}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '14530530-0195-51f1-a5a6-422980f85bba'),
  ('laundry', 'Market Lane', 4.59, 'USD', 5.4, '2026-11-30', '[{"date":"2026-09-01","price":5.0},{"date":"2026-10-01","price":4.77},{"date":"2026-11-01","price":4.59}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '2c3477fa-a22d-5606-b2f0-16cdb55169cf'),
  ('laundry', 'Corner Supply', 5.4, 'USD', null, null, '[{"date":"2026-09-01","price":5.89},{"date":"2026-10-01","price":5.62},{"date":"2026-11-01","price":5.4}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '61129bea-2c7c-5167-92fe-c7e1273310b8'),
  ('laundry', 'Market Lane', 4.13, 'EUR', 4.86, '2026-11-30', '[{"date":"2026-09-01","price":4.5},{"date":"2026-10-01","price":4.3},{"date":"2026-11-01","price":4.13}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'bdf7fbf7-4fbb-5b89-af8f-01fdee31832d'),
  ('laundry', 'Corner Supply', 4.86, 'EUR', null, null, '[{"date":"2026-09-01","price":5.3},{"date":"2026-10-01","price":5.05},{"date":"2026-11-01","price":4.86}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'b2741fbf-c6a6-51d3-983f-135140bc9004'),
  ('laundry', 'Market Lane', 40.16, 'MAD', 47.25, '2026-11-30', '[{"date":"2026-09-01","price":43.77},{"date":"2026-10-01","price":41.77},{"date":"2026-11-01","price":40.16}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '2c816a5c-907f-5185-b38a-78ef36b5e70b'),
  ('laundry', 'Corner Supply', 47.25, 'MAD', null, null, '[{"date":"2026-09-01","price":51.5},{"date":"2026-10-01","price":49.14},{"date":"2026-11-01","price":47.25}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '1d0e42ae-3408-50b7-83c9-966e51332876'),
  ('laundry', 'Market Lane', 3.67, 'GBP', 4.32, '2026-11-30', '[{"date":"2026-09-01","price":4.0},{"date":"2026-10-01","price":3.82},{"date":"2026-11-01","price":3.67}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'fad46f5b-0df6-508d-a67c-6cb79c2763e2'),
  ('laundry', 'Corner Supply', 4.32, 'GBP', null, null, '[{"date":"2026-09-01","price":4.71},{"date":"2026-10-01","price":4.49},{"date":"2026-11-01","price":4.32}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '566ef0f6-1a28-57fd-85bd-1376d87eafff'),
  ('soap', 'Market Lane', 2.55, 'USD', 3, '2026-11-30', '[{"date":"2026-09-01","price":2.78},{"date":"2026-10-01","price":2.65},{"date":"2026-11-01","price":2.55}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '349533b2-f1e9-5aae-b5e0-3d654761d77d'),
  ('soap', 'Corner Supply', 3, 'USD', null, null, '[{"date":"2026-09-01","price":3.27},{"date":"2026-10-01","price":3.12},{"date":"2026-11-01","price":3}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '7dc707b0-408d-5960-8232-466d5cf0c09c'),
  ('soap', 'Market Lane', 2.29, 'EUR', 2.7, '2026-11-30', '[{"date":"2026-09-01","price":2.5},{"date":"2026-10-01","price":2.38},{"date":"2026-11-01","price":2.29}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '6328fada-030a-5079-9764-df803eb16616'),
  ('soap', 'Corner Supply', 2.7, 'EUR', null, null, '[{"date":"2026-09-01","price":2.94},{"date":"2026-10-01","price":2.81},{"date":"2026-11-01","price":2.7}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'a7260a87-04ab-5ca1-88b9-e41c014c752d'),
  ('soap', 'Market Lane', 22.31, 'MAD', 26.25, '2026-11-30', '[{"date":"2026-09-01","price":24.32},{"date":"2026-10-01","price":23.2},{"date":"2026-11-01","price":22.31}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '23047cf5-3f21-5390-8354-b83e831e682b'),
  ('soap', 'Corner Supply', 26.25, 'MAD', null, null, '[{"date":"2026-09-01","price":28.61},{"date":"2026-10-01","price":27.3},{"date":"2026-11-01","price":26.25}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '79905a12-7a53-5d54-82f0-845e56c7a542'),
  ('soap', 'Market Lane', 2.04, 'GBP', 2.4, '2026-11-30', '[{"date":"2026-09-01","price":2.22},{"date":"2026-10-01","price":2.12},{"date":"2026-11-01","price":2.04}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '06c0381e-b030-5856-afef-bff8ff74ba5a'),
  ('soap', 'Corner Supply', 2.4, 'GBP', null, null, '[{"date":"2026-09-01","price":2.62},{"date":"2026-10-01","price":2.5},{"date":"2026-11-01","price":2.4}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'abed951f-d221-5015-ba08-517955f429ca'),
  ('bus-pass', 'Market Lane', 12.75, 'USD', 15, '2026-11-30', '[{"date":"2026-09-01","price":13.9},{"date":"2026-10-01","price":13.26},{"date":"2026-11-01","price":12.75}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '4255aa4b-a180-5e2b-96e2-9a7eee1e73c3'),
  ('bus-pass', 'Corner Supply', 15, 'USD', null, null, '[{"date":"2026-09-01","price":16.35},{"date":"2026-10-01","price":15.6},{"date":"2026-11-01","price":15}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '63efa6df-7684-5bfe-a35a-27bc336da1ab'),
  ('bus-pass', 'Market Lane', 11.47, 'EUR', 13.5, '2026-11-30', '[{"date":"2026-09-01","price":12.5},{"date":"2026-10-01","price":11.93},{"date":"2026-11-01","price":11.47}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'c1a303fe-5ffc-598e-a21a-037318d1b87b'),
  ('bus-pass', 'Corner Supply', 13.5, 'EUR', null, null, '[{"date":"2026-09-01","price":14.72},{"date":"2026-10-01","price":14.04},{"date":"2026-11-01","price":13.5}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '96274b7c-379f-5bba-a91c-06721aecdcd1'),
  ('bus-pass', 'Market Lane', 111.56, 'MAD', 131.25, '2026-11-30', '[{"date":"2026-09-01","price":121.6},{"date":"2026-10-01","price":116.02},{"date":"2026-11-01","price":111.56}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '3aae9db5-060c-5a1e-a9a6-1e923bd901b7'),
  ('bus-pass', 'Corner Supply', 131.25, 'MAD', null, null, '[{"date":"2026-09-01","price":143.06},{"date":"2026-10-01","price":136.5},{"date":"2026-11-01","price":131.25}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '7f7e92fb-8f79-53d4-a9d6-5107c168582d'),
  ('bus-pass', 'Market Lane', 10.2, 'GBP', 12.0, '2026-11-30', '[{"date":"2026-09-01","price":11.12},{"date":"2026-10-01","price":10.61},{"date":"2026-11-01","price":10.2}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '98bfe349-2836-57d2-aa8c-6800b01bc6c0'),
  ('bus-pass', 'Corner Supply', 12.0, 'GBP', null, null, '[{"date":"2026-09-01","price":13.08},{"date":"2026-10-01","price":12.48},{"date":"2026-11-01","price":12.0}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'd7651096-0486-5e80-b7b5-2eb5969d0388'),
  ('tissue', 'Market Lane', 3.57, 'USD', 4.2, '2026-11-30', '[{"date":"2026-09-01","price":3.89},{"date":"2026-10-01","price":3.71},{"date":"2026-11-01","price":3.57}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'f388c5cb-448c-5255-bfce-754f5abc39ee'),
  ('tissue', 'Corner Supply', 4.2, 'USD', null, null, '[{"date":"2026-09-01","price":4.58},{"date":"2026-10-01","price":4.37},{"date":"2026-11-01","price":4.2}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '6a360488-3d10-5da8-b798-3f4dcdeacd46'),
  ('tissue', 'Market Lane', 3.21, 'EUR', 3.78, '2026-11-30', '[{"date":"2026-09-01","price":3.5},{"date":"2026-10-01","price":3.34},{"date":"2026-11-01","price":3.21}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '85026611-3d48-51e5-97b1-bce2b02a1f94'),
  ('tissue', 'Corner Supply', 3.78, 'EUR', null, null, '[{"date":"2026-09-01","price":4.12},{"date":"2026-10-01","price":3.93},{"date":"2026-11-01","price":3.78}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'a211ee9f-75c1-59df-b446-6551b9533a7e'),
  ('tissue', 'Market Lane', 31.24, 'MAD', 36.75, '2026-11-30', '[{"date":"2026-09-01","price":34.05},{"date":"2026-10-01","price":32.49},{"date":"2026-11-01","price":31.24}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '88965a0e-ea5d-5947-ba9a-a1ed35d68d84'),
  ('tissue', 'Corner Supply', 36.75, 'MAD', null, null, '[{"date":"2026-09-01","price":40.06},{"date":"2026-10-01","price":38.22},{"date":"2026-11-01","price":36.75}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '406029a7-c487-5829-8c7b-3d0656d9618d'),
  ('tissue', 'Market Lane', 2.86, 'GBP', 3.36, '2026-11-30', '[{"date":"2026-09-01","price":3.12},{"date":"2026-10-01","price":2.97},{"date":"2026-11-01","price":2.86}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '8e01c06c-1c9a-5ec8-99e6-a73bfcb9e944'),
  ('tissue', 'Corner Supply', 3.36, 'GBP', null, null, '[{"date":"2026-09-01","price":3.66},{"date":"2026-10-01","price":3.49},{"date":"2026-11-01","price":3.36}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'b3b5897c-0a41-54fc-94a1-64446b428d1b');
insert into public.market_assets (symbol, name, asset_class, price, currency, description, risk_note, history, source_kind, source_name, source_url, as_of, id) values
  ('FDST', 'Fieldstone Industries', 'Stock', 52.4, 'USD', 'A fictional industrial company used to explore single-stock exposure.', 'A single company concentrates exposure to its business and industry.', '[{"date":"2026-06-01","price":45},{"date":"2026-07-01","price":47.5},{"date":"2026-08-01","price":46.75},{"date":"2026-09-01","price":51.7},{"date":"2026-10-01","price":49.2},{"date":"2026-11-01","price":52.4}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'e609c181-996f-5526-af80-708fdc6edd94'),
  ('WIDE', 'World equity basket', 'ETF', 106.8, 'USD', 'A fictional fund used to explore a basket of company shares.', 'An equity basket can fall with its underlying markets. Holdings and fees affect results.', '[{"date":"2026-06-01","price":100},{"date":"2026-07-01","price":102},{"date":"2026-08-01","price":99.1},{"date":"2026-09-01","price":104.6},{"date":"2026-10-01","price":103.5},{"date":"2026-11-01","price":106.8}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'b4cebc22-3630-5012-9ee4-44598098f10c'),
  ('EUUSD', 'Euro / US dollar', 'Forex', 1.08, 'USD', 'A sample US-dollar price for one euro.', 'Exchange rates can change rapidly. Domestic and foreign purchasing power can diverge.', '[{"date":"2026-06-01","price":1.06},{"date":"2026-07-01","price":1.07},{"date":"2026-08-01","price":1.09},{"date":"2026-09-01","price":1.05},{"date":"2026-10-01","price":1.07},{"date":"2026-11-01","price":1.08}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', '3f530e42-3940-5394-994e-3a383c5a183b'),
  ('GLDU', 'Gold reference unit', 'Gold', 76.4, 'USD', 'A fictional reference unit used to explore commodity price movements.', 'Gold prices fluctuate, and physical ownership can involve storage and transaction costs.', '[{"date":"2026-06-01","price":72},{"date":"2026-07-01","price":71},{"date":"2026-08-01","price":74},{"date":"2026-09-01","price":72.5},{"date":"2026-10-01","price":77},{"date":"2026-11-01","price":76.4}]'::jsonb, 'demo', 'Folio sample catalog', null, '2026-11-01', 'beb2896a-7a43-5c3a-b8d8-558b3d78833a');
commit;

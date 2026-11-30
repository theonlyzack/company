// Optional offline test runner. Supply the @electric-sql/pglite module or
// its absolute ES module path as the first argument. The bootstrap models
// only the Supabase roles, user table and auth.uid() consumed by the migration.
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.argv[2] || '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid stable language sql as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
  `);
  for (const file of ['../migrations/20261127000100_profiles.sql', './profile-security.sql']) {
    await db.exec(await readFile(new URL(file, import.meta.url), 'utf8'));
  }
  console.log('Passed all PostgreSQL profile consent, access, preservation and deletion checks.');
} finally {
  await db.close();
}

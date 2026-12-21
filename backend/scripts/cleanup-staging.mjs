// Cleans only disposable @messplus.invalid staging users and Staging fixtures.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createClient } = require('../node_modules/@supabase/supabase-js');

const root = path.resolve(import.meta.dirname, '..');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, '.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

async function main() {
  await sb
    .from('partner_kitchens')
    .update({ owner_user_id: null })
    .eq('id', '33333333-3333-4333-8333-333333333301');

  await sb
    .from('partner_kitchens')
    .delete()
    .eq('id', '33333333-3333-4333-8333-333333333302');

  await sb.from('campus_menu_items').delete().like('source_name', 'Staging %');

  const { data: list } = await sb.auth.admin.listUsers({ perPage: 200 });
  for (const u of list?.users ?? []) {
    if (u.email?.endsWith('@messplus.invalid')) {
      await sb.auth.admin.deleteUser(u.id);
    }
  }
  console.log('Staging cleanup complete.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

# Shared app setup

The app uses one shared Supabase workspace. Anyone can read its match data; only
emails listed as editors can change it.

## Supabase

1. Open the project's SQL Editor and run [`schema.sql`](./schema.sql).
2. In Authentication → Users, invite each editor by email.
3. Add each invited email to the editor allowlist from the SQL Editor:

   ```sql
   insert into public.app_editor_emails (email)
   values (lower('editor@example.com'))
   on conflict (email) do nothing;
   ```

   Replace the example with the invited user's email. The allowlist is also
   enforced by row-level security, so a signed-in non-editor cannot change data.
4. In Authentication → URL Configuration, allow the local app URL
   (`http://localhost:5173`) and the final Vercel deployment URL for redirects.

## Import existing browser data

The existing teams and match history are in IndexedDB for the browser origin
where they were recorded. Start this app locally in that same browser profile,
sign in with an invited editor account, and select **Import this browser’s saved
data to the shared app**. Do this before switching to the Vercel URL; browser
storage is isolated by origin.

The app preserves the local data until the first cloud snapshot contains data.
Once imported, other visitors load that shared snapshot automatically.

## Deploy on Vercel

Import the GitHub repository as a Vite project. Set the build command to
`npm run build` and the output directory to `dist`. Add these environment
variables for Production (and Preview if needed):

- `VITE_SUPABASE_URL`: the Supabase Project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key

The publishable key is intended for browser use. Never use a Supabase
service-role key in the app or Vercel's `VITE_` variables.

All match, team, player, and timeout information is publicly readable with
this access model. Review that before sharing the Vercel URL.

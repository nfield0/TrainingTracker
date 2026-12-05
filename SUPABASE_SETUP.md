# Supabase setup

1. Create a Supabase project.
2. In the SQL editor, run:

```sql
create table if not exists public.tracker_state (
  key text primary key,
  value text not null,
  updated_at timestamptz default now()
);

create table if not exists public.app_users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'team',
  created_at timestamptz default now()
);
```

3. Add a simple policy so authenticated users can read their own role row:

```sql
alter table public.app_users enable row level security;

create policy if not exists "Users can read their own profile"
  on public.app_users
  for select
  using (auth.uid() = id);
```

4. Copy [.env.example](.env.example) to .env and fill in your values:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

5. Restart the Vite dev server.

6. In Supabase **Authentication > URL Configuration**, add the app's site URL
   (for example `https://your-name.github.io/TrainingTracker/`) to **Redirect URLs**
   and **Site URL**. Supabase password recovery emails will return users to this
   app so they can enter a new password.

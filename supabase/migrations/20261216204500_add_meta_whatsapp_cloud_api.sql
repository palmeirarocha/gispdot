create table public.platform_whatsapp_cloud_config (
  singleton boolean primary key default true check (singleton),
  phone_number_id text not null check (phone_number_id ~ '^[0-9]{5,32}$'),
  waba_id text not null check (waba_id ~ '^[0-9]{5,32}$'),
  access_token_ciphertext text not null,
  access_token_iv text not null,
  app_secret_ciphertext text not null,
  app_secret_iv text not null,
  webhook_verify_token_ciphertext text not null,
  webhook_verify_token_iv text not null,
  graph_api_version text not null default 'v27.0' check (graph_api_version = 'v27.0'),
  active_provider text not null default 'uazapi' check (active_provider in ('meta', 'uazapi')),
  waba_subscribed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.platform_whatsapp_cloud_config enable row level security;
revoke all on public.platform_whatsapp_cloud_config from public, anon, authenticated;
grant select, insert, update on public.platform_whatsapp_cloud_config to service_role;


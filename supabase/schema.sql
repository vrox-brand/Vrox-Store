-- VROX orders schema
-- Apply this in the Supabase SQL Editor for the VROX project.
-- Customer writes are intentionally performed only by the trusted backend
-- using the service-role key. Never put that key in the browser.

create table if not exists public.vrox_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_id text not null unique,
  qikink_order_number text not null unique,
  items jsonb not null,
  shipping_address jsonb not null,
  subtotal numeric(10,2) not null check (subtotal >= 0),
  discount numeric(10,2) not null default 0 check (discount >= 0),
  shipping_fee numeric(10,2) not null default 0 check (shipping_fee >= 0),
  total_amount numeric(10,2) not null check (total_amount >= 0),
  currency text not null default 'INR',
  payment_status text not null default 'PENDING'
    check (payment_status in ('PENDING','PAID','FAILED','CANCELLED')),
  fulfillment_status text not null default 'NOT_SUBMITTED'
    check (fulfillment_status in ('NOT_SUBMITTED','SUBMITTING','SUBMITTED','NEEDS_ATTENTION')),
  cashfree_payment_session_id text,
  qikink_order_id text,
  fulfillment_error text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists vrox_orders_user_created_idx
  on public.vrox_orders (user_id, created_at desc);

alter table public.vrox_orders enable row level security;

-- Customers may read only their own order records.
drop policy if exists "Customers can read their own VROX orders" on public.vrox_orders;
create policy "Customers can read their own VROX orders"
  on public.vrox_orders for select
  to authenticated
  using (auth.uid() = user_id);

-- No client insert/update/delete policies: order mutations stay server-side.

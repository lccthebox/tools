-- Host of the page that sent a rejected TalkFlow API call (for example "localhost:5173"). Never a path or query.
alter table public.talkflow_app_events
  add column if not exists origin_host text check (origin_host is null or char_length(origin_host) <= 120);

-- ============================================================
--  저사양 타워 디펜스 · TD 전용 기록 (ALPHA v1.1.0)
--  Supabase / Postgres · safe RPC only (RLS + SECURITY DEFINER)
--  기존 public.game_accounts · fps_login · fps_register 를 그대로 쓰고
--  TD 기록만 public.td_profiles 에 따로 저장한다.
--  여러 번 실행해도 안전(idempotent).
-- ============================================================

-- ---------- TD 전용 기록 테이블 ----------
create table if not exists public.td_profiles (
  username     text primary key references public.game_accounts(username) on delete cascade,
  best_wave    int not null default 0,
  best_score   int not null default 0,
  wins         int not null default 0,
  games        int not null default 0,
  total_kills  int not null default 0,
  updated_at   timestamptz not null default now()
);

-- ---------- RPC: TD 기록 조회 (토큰 검증) ----------
create or replace function public.td_profile(p_username text, p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $fn$
declare
  v_user text := lower(btrim(coalesce(p_username, '')));
  v_row  public.game_accounts;
  v_td   public.td_profiles;
begin
  select * into v_row from public.game_accounts where username = v_user;
  if not found then
    return jsonb_build_object('ok', false, 'error', '계정을 찾을 수 없어', 'needLogin', true);
  end if;
  if v_row.session_token is null or v_row.session_token <> coalesce(p_token, '') then
    return jsonb_build_object('ok', false, 'error', '로그인이 만료됐어. 다시 로그인해줘', 'needLogin', true);
  end if;

  select * into v_td from public.td_profiles where username = v_user;
  return jsonb_build_object(
    'ok', true,
    'username', v_row.username,
    'display_name', v_row.display_name,
    'profile', jsonb_build_object(
      'best_wave',   coalesce(v_td.best_wave, 0),
      'best_score',  coalesce(v_td.best_score, 0),
      'wins',        coalesce(v_td.wins, 0),
      'games',       coalesce(v_td.games, 0),
      'total_kills', coalesce(v_td.total_kills, 0),
      'updated_at',  v_td.updated_at
    )
  );
end $fn$;

-- ---------- RPC: TD 기록 동기화 (토큰 검증 · greatest 병합) ----------
create or replace function public.td_sync(
  p_username text,
  p_token text,
  p_best_wave int default 0,
  p_best_score int default 0,
  p_wins int default 0,
  p_games int default 0,
  p_total_kills int default 0
) returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $fn$
declare
  v_user  text := lower(btrim(coalesce(p_username, '')));
  v_row   public.game_accounts;
  v_td    public.td_profiles;
  v_wave  int := least(1000000,   greatest(0, coalesce(p_best_wave, 0)));
  v_score int := least(1000000000, greatest(0, coalesce(p_best_score, 0)));
  v_wins  int := least(100000000, greatest(0, coalesce(p_wins, 0)));
  v_games int := least(100000000, greatest(0, coalesce(p_games, 0)));
  v_kills int := least(100000000, greatest(0, coalesce(p_total_kills, 0)));
begin
  select * into v_row from public.game_accounts where username = v_user;
  if not found then
    return jsonb_build_object('ok', false, 'error', '계정을 찾을 수 없어', 'needLogin', true);
  end if;
  if v_row.session_token is null or v_row.session_token <> coalesce(p_token, '') then
    return jsonb_build_object('ok', false, 'error', '로그인이 만료됐어. 다시 로그인해줘', 'needLogin', true);
  end if;

  insert into public.td_profiles as tp (username, best_wave, best_score, wins, games, total_kills, updated_at)
  values (v_user, v_wave, v_score, v_wins, v_games, v_kills, now())
  on conflict (username) do update set
    best_wave   = greatest(tp.best_wave, excluded.best_wave),
    best_score  = greatest(tp.best_score, excluded.best_score),
    wins        = greatest(tp.wins, excluded.wins),
    games       = greatest(tp.games, excluded.games),
    total_kills = greatest(tp.total_kills, excluded.total_kills),
    updated_at  = now();

  select * into v_td from public.td_profiles where username = v_user;
  return jsonb_build_object(
    'ok', true,
    'username', v_row.username,
    'display_name', v_row.display_name,
    'profile', jsonb_build_object(
      'best_wave',   v_td.best_wave,
      'best_score',  v_td.best_score,
      'wins',        v_td.wins,
      'games',       v_td.games,
      'total_kills', v_td.total_kills,
      'updated_at',  v_td.updated_at
    )
  );
end $fn$;

-- ---------- 접근 제어 ----------
alter table public.td_profiles enable row level security;
-- 정책을 하나도 만들지 않는다 → 테이블 직접 SELECT/UPDATE 는 anon 전면 차단 (RPC 로만 접근)
revoke all on public.td_profiles from anon, authenticated;

revoke all on function public.td_profile(text, text) from public;
revoke all on function public.td_sync(text, text, int, int, int, int, int) from public;
grant execute on function public.td_profile(text, text) to anon, authenticated;
grant execute on function public.td_sync(text, text, int, int, int, int, int) to anon, authenticated;

-- 확인용 (SQL Editor 에서만)
select table_name from information_schema.tables
  where table_schema = 'public' and table_name = 'td_profiles';

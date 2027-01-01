-- DANAT · Área do aluno — cobrança da mensalidade (vencimento no dia 25, Pix, bloqueio)
-- Os dados do Pix (chave e nome) NÃO ficam aqui: o treinador preenche na aba Mensalidades.

create table if not exists public.cobranca_config (
  id int primary key default 1 check (id = 1),
  ligada boolean not null default true,
  dia_venc int not null default 25 check (dia_venc between 1 and 28),
  dias_aviso int not null default 5 check (dias_aviso between 0 and 20),
  dias_tolerancia int not null default 5 check (dias_tolerancia between 0 and 31),
  inicio date not null default date '2027-01-01',
  pix_chave text, pix_nome text, pix_nome_qr text, pix_cidade text
);
insert into public.cobranca_config (id) values (1) on conflict do nothing;

create table if not exists public.cobranca_alunos (
  aluno_id uuid primary key references public.alunos(id) on delete cascade,
  valor numeric(10,2) check (valor is null or valor >= 0),
  cobrar_desde date,
  liberado_ate date,
  aviso_pago_em timestamptz,
  obs text
);

create table if not exists public.pagamentos (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.alunos(id) on delete cascade,
  competencia date not null,
  valor numeric(10,2),
  pago_em timestamptz not null default now(),
  obs text,
  unique (aluno_id, competencia)
);

alter table public.cobranca_config enable row level security;
alter table public.cobranca_alunos enable row level security;
alter table public.pagamentos enable row level security;
revoke all on public.cobranca_config, public.cobranca_alunos, public.pagamentos from anon;
grant select, insert, update, delete on public.cobranca_config, public.cobranca_alunos, public.pagamentos to authenticated;
drop policy if exists cc_tre on public.cobranca_config;
drop policy if exists ca_tre on public.cobranca_alunos;
drop policy if exists pg_tre on public.pagamentos;
create policy cc_tre on public.cobranca_config for all to authenticated using (is_treinador()) with check (is_treinador());
create policy ca_tre on public.cobranca_alunos for all to authenticated using (is_treinador()) with check (is_treinador());
create policy pg_tre on public.pagamentos for all to authenticated using (is_treinador()) with check (is_treinador());

-- Situação da mensalidade de um aluno (fuso de Porto Velho).
-- status: isento | em_dia | vencendo | vence_hoje | pendente | bloqueado
create or replace function public.status_mensalidade(p_aluno uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c cobranca_config; ca cobranca_alunos;
  hoje date := (now() at time zone 'America/Porto_Velho')::date;
  m date; lim date; venc date; st text; abertos int := 0; k date;
begin
  if p_aluno is null then return jsonb_build_object('status', 'isento'); end if;
  if not (is_treinador() or p_aluno = meu_aluno_id()) then raise exception 'so_treinador'; end if;
  select * into c from cobranca_config where id = 1;
  select * into ca from cobranca_alunos where aluno_id = p_aluno;
  if c.id is null or not c.ligada or ca.aluno_id is null or ca.valor is null or ca.valor <= 0 then
    return jsonb_build_object('status', 'isento');
  end if;
  m := date_trunc('month', coalesce(ca.cobrar_desde, c.inicio))::date;
  lim := date_trunc('month', hoje + c.dias_aviso)::date;
  while m <= lim and exists (select 1 from pagamentos where aluno_id = p_aluno and competencia = m) loop
    m := (m + interval '1 month')::date;
  end loop;
  venc := m + (c.dia_venc - 1);
  if hoje < venc - c.dias_aviso then st := 'em_dia';
  elsif hoje < venc then st := 'vencendo';
  elsif hoje = venc then st := 'vence_hoje';
  elsif hoje <= venc + c.dias_tolerancia then st := 'pendente';
  else st := 'bloqueado';
  end if;
  if st = 'bloqueado' and ca.liberado_ate is not null and ca.liberado_ate >= hoje then st := 'pendente'; end if;
  k := m;
  while k + (c.dia_venc - 1) <= hoje loop
    if not exists (select 1 from pagamentos where aluno_id = p_aluno and competencia = k) then abertos := abertos + 1; end if;
    k := (k + interval '1 month')::date;
  end loop;
  return jsonb_build_object('status', st, 'competencia', m, 'vencimento', venc, 'corte', venc + c.dias_tolerancia + 1,
    'valor', ca.valor, 'dias', venc - hoje, 'abertos', abertos, 'liberado_ate', ca.liberado_ate,
    'aviso_pago_em', ca.aviso_pago_em, 'hoje', hoje);
end $$;

create or replace function public.acesso_liberado()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(status_mensalidade(meu_aluno_id()) ->> 'status', '') <> 'bloqueado';
$$;

-- Aluno: a própria situação + dados do Pix para pagar.
create or replace function public.minha_mensalidade()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb; c cobranca_config; u text;
begin
  s := status_mensalidade(meu_aluno_id());
  if s ->> 'status' = 'isento' then return s; end if;
  select * into c from cobranca_config where id = 1;
  select usuario into u from alunos where id = meu_aluno_id();
  return s || jsonb_build_object('pix_chave', c.pix_chave, 'pix_nome', c.pix_nome, 'pix_nome_qr', c.pix_nome_qr,
    'pix_cidade', c.pix_cidade, 'usuario', u);
end $$;

-- Aluno avisa que pagou (o treinador confirma na aba Mensalidades).
create or replace function public.avisar_pagamento()
returns void language sql security definer set search_path = public as $$
  update cobranca_alunos set aviso_pago_em = now() where aluno_id = meu_aluno_id();
$$;

-- Treinador: situação de todos os alunos.
create or replace function public.painel_cobranca()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_treinador() then raise exception 'so_treinador'; end if;
  return coalesce((select jsonb_object_agg(a.id, status_mensalidade(a.id)) from alunos a), '{}'::jsonb);
end $$;

revoke execute on function public.status_mensalidade(uuid), public.acesso_liberado(), public.minha_mensalidade(),
  public.avisar_pagamento(), public.painel_cobranca() from public, anon;
grant execute on function public.status_mensalidade(uuid), public.acesso_liberado(), public.minha_mensalidade(),
  public.avisar_pagamento(), public.painel_cobranca() to authenticated;

-- Bloqueio de verdade: aluno com mensalidade vencida (passou a tolerância) não lê treinos nem lança.
drop policy if exists s_pag on public.semanas;
drop policy if exists r_pag on public.registros;
create policy s_pag on public.semanas as restrictive for select to authenticated using (is_treinador() or acesso_liberado());
create policy r_pag on public.registros as restrictive for all to authenticated
  using (is_treinador() or acesso_liberado()) with check (is_treinador() or acesso_liberado());

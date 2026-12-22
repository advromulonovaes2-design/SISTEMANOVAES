-- =====================================================================
--  BANCO DE DADOS DO ESCRITÓRIO PALHA NOVAES  (cole tudo no SQL Editor do Supabase)
--  ANTES DE RODAR: troque SEU-EMAIL-AQUI@gmail.com (lá no final)
--  pelo e-mail que você vai usar para entrar no sistema.
--  Pode rodar de novo sem perder dados.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Quem pode entrar
-- ---------------------------------------------------------------------
create table if not exists public.acesso (
  email     text primary key,
  criado_em timestamptz not null default now()
);

create table if not exists public.config (
  id    text primary key,
  dados jsonb not null default '{}'::jsonb
);

-- Liberado = e-mail na lista E (verificação em duas etapas feita, ou a pessoa
-- não usa duas etapas e o escritório não exige)
create or replace function public.autorizado()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.acesso where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
     and (
       coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
       or (
         not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
         and coalesce((select (dados ->> 'mfaObrigatorio')::boolean from public.config where id = 'geral'), false) = false
       )
     );
$$;
revoke all on function public.autorizado() from public, anon;
grant execute on function public.autorizado() to authenticated;

-- Diz ao sistema o que falta para a pessoa entrar
create or replace function public.estado_acesso()
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare
  e text := lower(coalesce(auth.jwt() ->> 'email', ''));
  tem boolean;
  obrig boolean;
begin
  if not exists (select 1 from public.acesso where lower(email) = e) then return 'sem_permissao'; end if;
  select exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified') into tem;
  if tem and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then return 'codigo'; end if;
  select coalesce((dados ->> 'mfaObrigatorio')::boolean, false) into obrig from public.config where id = 'geral';
  if not tem and coalesce(obrig, false) then return 'cadastrar_mfa'; end if;
  return 'ok';
end $$;
revoke all on function public.estado_acesso() from public, anon;
grant execute on function public.estado_acesso() to authenticated;

-- ---------------------------------------------------------------------
-- Tabelas principais (cada registro guarda seus campos em "dados")
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['equipe','clientes','processos','prazos','tarefas','honorarios','documentos','eventos','juri','modelos'] loop
    execute format('create table if not exists public.%I (
      id            uuid primary key default gen_random_uuid(),
      dados         jsonb not null default ''{}''::jsonb,
      criado_em     timestamptz not null default now(),
      atualizado_em timestamptz not null default now())', t);
  end loop;
end $$;

-- Intimações encontradas pelo robô no DJEN
create table if not exists public.intimacoes (
  hash                  text primary key,
  djen_id               text,
  origem                text,
  oab                   text,
  cliente_id            uuid,
  responsavel_id        uuid,
  numero                text,
  tribunal              text,
  orgao                 text,
  classe                text,
  tipo                  text,
  tipo_documento        text,
  data_disponibilizacao date,
  texto                 text,
  link                  text,
  partes                text,
  ultima_mov            text,
  ultima_mov_data       timestamptz,
  status                text not null default 'nova',
  processo_id           uuid,
  bruto                 jsonb,
  criado_em             timestamptz not null default now()
);
create index if not exists intimacoes_data_idx on public.intimacoes (data_disponibilizacao desc);

-- Última movimentação de cada processo (DataJud / CNJ)
create table if not exists public.movimentacoes (
  numero        text primary key,
  nome          text,
  data          timestamptz,
  classe        text,
  orgao         text,
  atualizado_em timestamptz not null default now()
);

-- Aparelhos que recebem notificação no celular
create table if not exists public.push (
  endpoint   text primary key,
  email      text,
  membro_id  uuid,
  assinatura jsonb not null,
  aparelho   text,
  criado_em  timestamptz not null default now()
);

-- Links para o cliente enviar documentos
create table if not exists public.envios (
  token      uuid primary key default gen_random_uuid(),
  cliente_id uuid not null,
  itens      jsonb not null default '[]'::jsonb,
  criado_por text,
  criado_em  timestamptz not null default now(),
  expira     timestamptz not null default now() + interval '30 days',
  ativo      boolean not null default true
);
create table if not exists public.envios_arquivos (
  id            bigint generated always as identity primary key,
  token         uuid not null,
  cliente_id    uuid not null,
  item          text,
  rotulo        text,
  caminho       text not null,
  nome_original text,
  tamanho       bigint,
  status        text not null default 'novo',
  notificado    boolean not null default false,
  criado_em     timestamptz not null default now()
);
create index if not exists envios_arquivos_cliente_idx on public.envios_arquivos (cliente_id, criado_em desc);

-- ---------------------------------------------------------------------
-- Histórico: quem criou, alterou ou excluiu o quê (não pode ser apagado pelo sistema)
-- ---------------------------------------------------------------------
create table if not exists public.historico (
  id          bigint generated always as identity primary key,
  quando      timestamptz not null default now(),
  usuario     text,
  acao        text,
  tabela      text,
  registro_id text,
  titulo      text,
  campos      text[],
  antes       jsonb
);
create index if not exists historico_quando_idx on public.historico (quando desc);
create index if not exists historico_registro_idx on public.historico (tabela, registro_id);

create or replace function public.registrar_historico()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  quem text := coalesce(auth.jwt() ->> 'email', 'robô / sistema');
  d jsonb;
  tit text;
  mud text[];
  ult bigint;
begin
  -- o registro do horário do robô não entra no histórico
  if tg_table_name = 'config' then
    if coalesce(new.id::text, old.id::text) = 'robo' then return null; end if;
  end if;
  d := case when tg_op = 'DELETE' then old.dados else new.dados end;
  tit := coalesce(d ->> 'nome', d ->> 'titulo', d ->> 'descricao', d ->> 'numero', d ->> 'reus', d ->> 'objeto', '');
  if tg_op = 'DELETE' then
    insert into historico (usuario, acao, tabela, registro_id, titulo, antes)
    values (quem, 'excluiu', tg_table_name, old.id::text, left(tit, 200), to_jsonb(old));
    return old;
  elsif tg_op = 'INSERT' then
    insert into historico (usuario, acao, tabela, registro_id, titulo)
    values (quem, 'criou', tg_table_name, new.id::text, left(tit, 200));
    return new;
  end if;
  select array_agg(k) into mud from (
    select key as k from jsonb_each(new.dados) where (old.dados -> key) is distinct from value
    union
    select key from jsonb_each(old.dados) where not (new.dados ? key)
  ) s;
  if mud is null then return new; end if;
  -- várias alterações seguidas da mesma pessoa no mesmo registro viram uma linha só (10 min)
  select id into ult from historico
   where tabela = tg_table_name and registro_id = new.id::text and usuario = quem and acao = 'alterou'
     and quando > now() - interval '10 minutes'
   order by id desc limit 1;
  if ult is not null then
    update historico set campos = (select array(select distinct unnest(coalesce(campos, '{}') || mud))), quando = now(), titulo = left(tit, 200)
     where id = ult;
    return new;
  end if;
  insert into historico (usuario, acao, tabela, registro_id, titulo, campos, antes)
  values (quem, 'alterou', tg_table_name, new.id::text, left(tit, 200), mud,
          (select jsonb_object_agg(k, case when length(coalesce(old.dados -> k, 'null'::jsonb)::text) > 2000 then '"(texto longo)"'::jsonb else old.dados -> k end) from unnest(mud) k));
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['equipe','clientes','processos','prazos','tarefas','honorarios','documentos','eventos','juri','modelos','config'] loop
    execute format('drop trigger if exists historico on public.%I', t);
    execute format('create trigger historico after insert or update or delete on public.%I for each row execute function public.registrar_historico()', t);
  end loop;
end $$;
-- a função do histórico só roda pelos gatilhos, nunca chamada direto
revoke execute on function public.registrar_historico() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Segurança: ninguém lê nem grava sem estar logado E autorizado
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['equipe','clientes','processos','prazos','tarefas','honorarios','documentos','eventos','juri','modelos','config','intimacoes','movimentacoes','acesso','push','envios','envios_arquivos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists escritorio on public.%I', t);
    execute format('create policy escritorio on public.%I for all to authenticated using (public.autorizado()) with check (public.autorizado())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- histórico: a equipe só lê e acrescenta; ninguém altera nem apaga
alter table public.historico enable row level security;
drop policy if exists ler on public.historico;
drop policy if exists registrar on public.historico;
create policy ler on public.historico for select to authenticated using (public.autorizado());
create policy registrar on public.historico for insert to authenticated with check (public.autorizado() and acao in ('viu senha gov.br', 'copiou senha gov.br', 'restaurou'));
revoke all on public.historico from anon, authenticated;
grant select, insert on public.historico to authenticated;

-- ---------------------------------------------------------------------
-- Gestores e equipe
--   Gestores: tudo, inclusive Ajustes, Equipe, Acessos, Financeiro,
--             Relatórios, Histórico e excluir registros.
--   Equipe:   trabalha em clientes, processos, prazos, tarefas, júri,
--             documentos e agenda; não vê financeiro nem histórico e
--             não exclui (só cartões de tarefa).
-- ---------------------------------------------------------------------
alter table public.acesso add column if not exists gestor boolean not null default false;
alter table public.acesso add column if not exists liberado_por text;

-- se ninguém é gestor ainda (instalação antiga), o primeiro e-mail liberado vira gestor
update public.acesso set gestor = true
where not exists (select 1 from public.acesso where gestor)
  and email = (select email from public.acesso order by criado_em, email limit 1);

create or replace function public.eh_gestor()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.autorizado()
     and exists (select 1 from public.acesso where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) and gestor);
$$;
revoke all on function public.eh_gestor() from public, anon;
grant execute on function public.eh_gestor() to authenticated;

create or replace function public.meu_papel()
returns text
language sql stable security definer
set search_path = public
as $$
  select case when public.eh_gestor() then 'gestor' when public.autorizado() then 'equipe' else 'nenhum' end;
$$;
revoke all on function public.meu_papel() from public, anon;
grant execute on function public.meu_papel() to authenticated;

-- lista para a aba Acessos (só gestores recebem linhas): quem está liberado
-- e quem já criou conta mas ainda não foi liberado
create or replace function public.acessos_info()
returns table (email text, gestor boolean, liberado boolean, conta boolean, confirmado boolean,
               ultimo_acesso timestamptz, duas_etapas boolean, desde timestamptz, liberado_por text)
language sql stable security definer
set search_path = public
as $$
  select lower(coalesce(a.email, u.email::text)), coalesce(a.gestor, false), a.email is not null, u.id is not null,
         u.email_confirmed_at is not null, u.last_sign_in_at,
         exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
         coalesce(a.criado_em, u.created_at), a.liberado_por
  from public.acesso a
  full join auth.users u on lower(u.email::text) = lower(a.email)
  where public.eh_gestor()
  order by 3 desc, 2 desc, 1;
$$;
revoke all on function public.acessos_info() from public, anon;
grant execute on function public.acessos_info() to authenticated;

-- e-mail sempre minúsculo; ninguém tira o próprio acesso de gestor (evita ficar sem gestor)
create or replace function public.acesso_protege()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare eu text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if tg_op in ('UPDATE', 'DELETE') and eu <> '' and lower(old.email) = eu and old.gestor
     and (tg_op = 'DELETE' or not new.gestor or lower(new.email) <> eu) then
    raise exception 'Você não pode tirar o seu próprio acesso de gestor. Peça ao outro gestor.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := lower(trim(new.email));
  if tg_op = 'INSERT' and eu <> '' then new.liberado_por := eu; end if;
  return new;
end $$;
revoke execute on function public.acesso_protege() from public, anon, authenticated;
drop trigger if exists protege on public.acesso;
create trigger protege before insert or update or delete on public.acesso for each row execute function public.acesso_protege();

do $$
declare t text;
begin
  -- equipe lê, cria e altera; só gestores excluem
  foreach t in array array['clientes','processos','prazos','documentos','eventos','juri','modelos','intimacoes','movimentacoes','envios','envios_arquivos'] loop
    execute format('drop policy if exists escritorio on public.%I', t);
    execute format('drop policy if exists ler on public.%I', t);
    execute format('drop policy if exists criar on public.%I', t);
    execute format('drop policy if exists alterar on public.%I', t);
    execute format('drop policy if exists excluir on public.%I', t);
    execute format('create policy ler on public.%I for select to authenticated using (public.autorizado())', t);
    execute format('create policy criar on public.%I for insert to authenticated with check (public.autorizado())', t);
    execute format('create policy alterar on public.%I for update to authenticated using (public.autorizado()) with check (public.autorizado())', t);
    execute format('create policy excluir on public.%I for delete to authenticated using (public.eh_gestor())', t);
  end loop;
  -- só gestores: financeiro e lista de acessos
  foreach t in array array['honorarios','acesso'] loop
    execute format('drop policy if exists escritorio on public.%I', t);
    execute format('drop policy if exists gestores on public.%I', t);
    execute format('create policy gestores on public.%I for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor())', t);
  end loop;
  -- todos leem; só gestores gravam: ajustes do escritório e equipe
  foreach t in array array['config','equipe'] loop
    execute format('drop policy if exists escritorio on public.%I', t);
    execute format('drop policy if exists ler on public.%I', t);
    execute format('drop policy if exists gestores on public.%I', t);
    execute format('create policy ler on public.%I for select to authenticated using (public.autorizado())', t);
    execute format('create policy gestores on public.%I for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor())', t);
  end loop;
end $$;

-- cada pessoa pode atualizar o próprio cadastro na equipe (Telegram, WhatsApp...), sem trocar o e-mail
drop policy if exists proprio on public.equipe;
create policy proprio on public.equipe for update to authenticated
  using (public.autorizado() and lower(dados ->> 'email') = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (public.autorizado() and lower(dados ->> 'email') = lower(coalesce(auth.jwt() ->> 'email', '')));

-- histórico: só gestores leem; a equipe continua registrando quando vê senha gov.br
drop policy if exists ler on public.historico;
create policy ler on public.historico for select to authenticated using (public.eh_gestor());

-- ---------------------------------------------------------------------
-- Agenda no celular: cada pessoa tem um link secreto (Google Agenda, iPhone, Outlook)
-- ---------------------------------------------------------------------
alter table public.acesso add column if not exists agenda_token uuid;

create or replace function public.meu_link_agenda(p_novo boolean default false)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  e text := lower(coalesce(auth.jwt() ->> 'email', ''));
  t uuid;
begin
  if not public.autorizado() then return null; end if;
  select agenda_token into t from public.acesso where lower(email) = e;
  if t is null or p_novo then
    t := gen_random_uuid();
    update public.acesso set agenda_token = t where lower(email) = e;
  end if;
  return t;
end $$;
revoke all on function public.meu_link_agenda(boolean) from public, anon;
grant execute on function public.meu_link_agenda(boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Acompanhamento pelo cliente: link que mostra a fase dos processos dele
-- ---------------------------------------------------------------------
create table if not exists public.acompanhamentos (
  token      uuid primary key default gen_random_uuid(),
  cliente_id uuid not null,
  criado_por text,
  criado_em  timestamptz not null default now(),
  ativo      boolean not null default true
);
alter table public.acompanhamentos enable row level security;
drop policy if exists escritorio on public.acompanhamentos;
create policy escritorio on public.acompanhamentos for all to authenticated using (public.autorizado()) with check (public.autorizado());
revoke all on public.acompanhamentos from anon;
grant select, insert, update, delete on public.acompanhamentos to authenticated;

create or replace function public.acompanhamento_info(p_token uuid)
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'cliente', split_part(coalesce(c.dados ->> 'nome', ''), ' ', 1),
    'escritorio', coalesce(nullif(g.dados ->> 'nome', ''), 'Palha Novaes Advocacia'),
    'telefone', coalesce(g.dados ->> 'telefone', ''),
    'processos', coalesce((
      select json_agg(json_build_object(
        'numero', p.dados ->> 'numero',
        'area', p.dados ->> 'area',
        'fase', nullif(case p.dados ->> 'area'
                  when 'Previdenciário' then p.dados ->> 'fasePrev'
                  when 'Criminal' then p.dados ->> 'faseCrim'
                  when 'Trabalhista' then p.dados ->> 'faseTrab'
                  when 'Outro' then p.dados ->> 'faseOutro'
                  else coalesce(nullif(p.dados ->> 'fasePrev', ''), nullif(p.dados ->> 'faseCrim', ''), nullif(p.dados ->> 'faseTrab', ''), p.dados ->> 'faseOutro')
                end, ''),
        'especie', case when p.dados ->> 'area' = 'Previdenciário' then p.dados ->> 'especie' end,
        'tribunal', p.dados ->> 'tribunal',
        'vara', p.dados ->> 'vara',
        'movimento', m.nome,
        'movimento_data', m.data,
        'compromissos', coalesce((
          select json_agg(json_build_object('tipo', e.dados ->> 'tipo', 'data', e.dados ->> 'data', 'hora', e.dados ->> 'hora',
                                            'modalidade', e.dados ->> 'modalidade', 'local', e.dados ->> 'local')
                          order by e.dados ->> 'data', e.dados ->> 'hora')
          from public.eventos e
          where e.dados ->> 'processoId' = p.id::text
            and e.dados ->> 'data' >= to_char(current_date, 'YYYY-MM-DD')
            and coalesce(e.dados ->> 'concluido', 'false') <> 'true'
            and e.dados ->> 'tipo' in ('Audiência', 'Perícia judicial', 'Perícia administrativa (INSS)', 'Plenário do Júri', 'Sessão de julgamento', 'Reunião com cliente', 'Atendimento')
        ), '[]'::json)
      ) order by p.dados ->> 'numero')
      from public.processos p
      left join public.movimentacoes m on m.numero = regexp_replace(coalesce(p.dados ->> 'numero', ''), '\D', '', 'g')
      where p.dados ->> 'clienteId' = c.id::text
    ), '[]'::json)
  )
  from public.acompanhamentos a
  join public.clientes c on c.id = a.cliente_id
  left join public.config g on g.id = 'geral'
  where a.token = p_token and a.ativo;
$$;
grant execute on function public.acompanhamento_info(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Intimações mais leves: classificação calculada pelo próprio banco
-- (o sistema não precisa baixar o texto de todas as publicações)
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'intimacoes' and column_name = 'f_arq') then
    alter table public.intimacoes
      add column f_arq boolean generated always as (
        coalesce(tipo_documento, '') !~* '(senten|ac[óo]rd|ementa)'
        and coalesce(texto, '') ~* '(arquivamento definitivo|determino o arquivamento|arquivem-se|arquive-se|ao arquivo|autos arquivados|processo arquivado|baixa definitiva|baixem os autos)'
        and coalesce(texto, '') !~* 'desarquiv') stored,
      add column f_sent boolean generated always as (
        coalesce(tipo_documento, '') ~* '(senten|ac[óo]rd|ementa)'
        or coalesce(texto, '') ~* '(julgo (im)?procedente|julgo parcialmente|extingo o processo|recurso inominado|contrarraz|recurso de apela[çc][ãa]o|recurso ordin[áa]rio)') stored,
      add column f_aud boolean generated always as (
        (coalesce(tipo, '') || ' ' || coalesce(tipo_documento, '') || ' ' || coalesce(texto, '')) ~* 'audi[êe]ncia') stored,
      add column aud_data text generated always as (
        regexp_replace(substring(coalesce(texto, '') from 'audi[êe]ncia.{0,220}?([0-9]{2}/[0-9]{2}/[0-9]{4})'), '([0-9]{2})/([0-9]{2})/([0-9]{4})', '\3-\2-\1')) stored;
  end if;
end $$;

-- data da audiência escrita de vários jeitos: 15/12/2026, 15.12.2026, 15-12-2026 ou "15 de dezembro de 2026"
create or replace function public.extrair_data_audiencia(t text)
returns text
language plpgsql immutable
as $$
declare
  a text; b text; la int; lb int; m text[];
  meses constant text[] := array['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  mes int;
begin
  if t is null or t !~* 'audi[êe]ncia' then return null; end if;
  a := substring(t from '(?i)(audi[êe]ncia.{0,220}?[0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{4})');
  b := substring(t from '(?i)(audi[êe]ncia.{0,220}?[0-9]{1,2}º? de (?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro) de [0-9]{4})');
  la := coalesce(length(a), 100000); lb := coalesce(length(b), 100000);
  if a is not null and la <= lb then
    m := regexp_match(a, '([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{4})$');
    if m is null or m[2]::int not between 1 and 12 or m[1]::int not between 1 and 31 then return null; end if;
    return m[3] || '-' || lpad(m[2], 2, '0') || '-' || lpad(m[1], 2, '0');
  elsif b is not null then
    m := regexp_match(lower(b), '([0-9]{1,2})º? de ([a-zç]+) de ([0-9]{4})$');
    if m is null then return null; end if;
    mes := array_position(meses, replace(m[2], 'marco', 'março'));
    if mes is null or m[1]::int not between 1 and 31 then return null; end if;
    return m[3] || '-' || lpad(mes::text, 2, '0') || '-' || lpad(m[1], 2, '0');
  end if;
  return null;
end $$;

do $$ begin
  -- troca a versão antiga da coluna (só entendia 15/12/2026)
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'intimacoes' and column_name = 'aud_data'
             and coalesce(generation_expression, '') not like '%extrair_data_audiencia%') then
    alter table public.intimacoes drop column aud_data;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'intimacoes' and column_name = 'aud_data') then
    alter table public.intimacoes add column aud_data text generated always as (public.extrair_data_audiencia(texto)) stored;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Registro de erros: o que der errado na tela de alguém fica anotado
-- para os gestores (Saúde do sistema) e para a manutenção
-- ---------------------------------------------------------------------
create table if not exists public.erros (
  id       bigint generated always as identity primary key,
  quando   timestamptz not null default now(),
  usuario  text,
  versao   text,
  tela     text,
  mensagem text,
  detalhe  text,
  agente   text
);
alter table public.erros enable row level security;
drop policy if exists anotar on public.erros;
drop policy if exists ler on public.erros;
drop policy if exists limpar on public.erros;
create policy anotar on public.erros for insert to authenticated with check (public.autorizado() and lower(coalesce(usuario, '')) = lower(coalesce(auth.jwt() ->> 'email', '')));
create policy ler on public.erros for select to authenticated using (public.eh_gestor());
create policy limpar on public.erros for delete to authenticated using (public.eh_gestor());
revoke all on public.erros from anon;
grant select, insert, delete on public.erros to authenticated;

-- ---------------------------------------------------------------------
-- Assistente de IA: registro de uso (quantos pedidos e tokens por pessoa)
-- só a função "ia" grava; gestores leem para acompanhar o custo
-- ---------------------------------------------------------------------
create table if not exists public.ia_uso (
  id             bigint generated always as identity primary key,
  quando         timestamptz not null default now(),
  email          text,
  modelo         text,
  tokens_entrada integer default 0,
  tokens_saida   integer default 0
);
create index if not exists ia_uso_email_quando on public.ia_uso (email, quando);
alter table public.ia_uso enable row level security;
drop policy if exists ler on public.ia_uso;
create policy ler on public.ia_uso for select to authenticated using (public.eh_gestor());
revoke all on public.ia_uso from anon;
grant select on public.ia_uso to authenticated;

-- ---------------------------------------------------------------------
-- Envio de documentos pelo cliente (página pública com link)
-- ---------------------------------------------------------------------
create or replace function public.token_envio_valido(p text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.envios e where e.token::text = p and e.ativo and e.expira > now());
$$;
grant execute on function public.token_envio_valido(text) to anon, authenticated;

create or replace function public.envio_info(p_token uuid)
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'cliente', split_part(coalesce(c.dados ->> 'nome', ''), ' ', 1),
    'escritorio', coalesce((select dados ->> 'nome' from public.config where id = 'geral'), 'Palha Novaes Advocacia'),
    'expira', e.expira,
    'itens', e.itens,
    'enviados', coalesce((select json_agg(json_build_object('item', a.item, 'rotulo', a.rotulo, 'quando', a.criado_em) order by a.id)
                          from public.envios_arquivos a where a.token = e.token), '[]'::json))
  from public.envios e
  left join public.clientes c on c.id = e.cliente_id
  where e.token = p_token and e.ativo and e.expira > now();
$$;
grant execute on function public.envio_info(uuid) to anon, authenticated;

create or replace function public.envio_registrar(p_token uuid, p_item text, p_rotulo text, p_caminho text, p_nome text, p_tamanho bigint)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare cli uuid;
begin
  select cliente_id into cli from public.envios where token = p_token and ativo and expira > now();
  if cli is null then return false; end if;
  if p_caminho not like p_token::text || '/%' then return false; end if;
  if (select count(*) from public.envios_arquivos where token = p_token) >= 80 then return false; end if;
  insert into public.envios_arquivos (token, cliente_id, item, rotulo, caminho, nome_original, tamanho)
  values (p_token, cli, left(p_item, 60), left(p_rotulo, 200), p_caminho, left(p_nome, 200), p_tamanho);
  return true;
end $$;
grant execute on function public.envio_registrar(uuid, text, text, text, text, bigint) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Pastas de arquivos (todas privadas)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 26214400)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('envios', 'envios', false, 15728640, array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

drop policy if exists arquivos_escritorio on storage.objects;
create policy arquivos_escritorio on storage.objects
  for all to authenticated
  using (bucket_id in ('arquivos', 'envios') and public.autorizado())
  with check (bucket_id in ('arquivos', 'envios') and public.autorizado());

drop policy if exists backups_ler on storage.objects;
create policy backups_ler on storage.objects
  for select to authenticated
  using (bucket_id = 'backups' and public.autorizado());

-- o cliente (sem login) só consegue ENVIAR para a pasta do próprio link válido; não lê nada
drop policy if exists envios_cliente on storage.objects;
create policy envios_cliente on storage.objects
  for insert to anon
  with check (bucket_id = 'envios' and public.token_envio_valido((storage.foldername(name))[1]));

-- ---------------------------------------------------------------------
-- Atualização ao vivo entre a equipe
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['equipe','clientes','processos','prazos','tarefas','honorarios','documentos','eventos','juri','modelos','config','intimacoes','movimentacoes','envios_arquivos'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Ficha de cadastro pelo cliente (página pública cadastro.html com link)
-- O cliente preenche os dados e escolhe uma palavra-chave de segurança
-- (contra o golpe do falso advogado). Ao enviar, o sistema cadastra ou
-- atualiza o cliente e liga ao processo do link.
-- ---------------------------------------------------------------------
create table if not exists public.fichas (
  token          uuid primary key default gen_random_uuid(),
  processo_id    uuid,
  cliente_id     uuid,
  criado_por     text,
  criado_em      timestamptz not null default now(),
  expira         timestamptz not null default now() + interval '15 days',
  usado_em       timestamptz,
  cliente_salvo  uuid,
  ativo          boolean not null default true
);
alter table public.fichas enable row level security;
drop policy if exists escritorio on public.fichas;
create policy escritorio on public.fichas for all to authenticated using (public.autorizado()) with check (public.autorizado());
revoke all on public.fichas from anon;
grant select, insert, update, delete on public.fichas to authenticated;

create or replace function public.ficha_info(p_token uuid)
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'escritorio', coalesce(nullif((select dados ->> 'nome' from public.config where id = 'geral'), ''), 'Escritório de advocacia'),
    'telefone', coalesce((select dados ->> 'telefone' from public.config where id = 'geral'), ''),
    'cliente', split_part(coalesce(c.dados ->> 'nome', ''), ' ', 1),
    'processo', coalesce(p.dados ->> 'numero', ''),
    'usado', f.usado_em is not null,
    'valido', f.ativo and f.expira > now() and f.usado_em is null)
  from public.fichas f
  left join public.clientes c on c.id = f.cliente_id
  left join public.processos p on p.id = f.processo_id
  where f.token = p_token;
$$;
grant execute on function public.ficha_info(uuid) to anon, authenticated;

create or replace function public.ficha_enviar(p_token uuid, p_dados jsonb)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  f public.fichas%rowtype;
  campos text[] := array['nome','nacionalidade','estadoCivil','profissao','nascimento','cpf','rg','rgOrgao','mae',
                         'telefone','email','cep','logradouro','numero','complemento','bairro','cidade','uf','nit'];
  k text;
  v text;
  novo jsonb := '{}'::jsonb;
  cpf_dig text;
  palavra text;
  cid uuid;
  ligado boolean := false;
begin
  select * into f from public.fichas where token = p_token for update;
  if not found or not f.ativo or f.expira <= now() then return json_build_object('ok', false, 'erro', 'link_invalido'); end if;
  if f.usado_em is not null then return json_build_object('ok', false, 'erro', 'ja_enviado'); end if;
  if jsonb_typeof(p_dados) <> 'object' then return json_build_object('ok', false, 'erro', 'dados'); end if;

  foreach k in array campos loop
    v := btrim(coalesce(p_dados ->> k, ''));
    if v <> '' then novo := novo || jsonb_build_object(k, left(v, 200)); end if;
  end loop;
  cpf_dig := regexp_replace(coalesce(novo ->> 'cpf', ''), '\D', '', 'g');
  palavra := left(btrim(coalesce(p_dados ->> 'palavraChave', '')), 60);
  if coalesce(novo ->> 'nome', '') = '' or length(novo ->> 'nome') < 5 then return json_build_object('ok', false, 'erro', 'nome'); end if;
  if length(cpf_dig) <> 11 or cpf_dig ~ '^(\d)\1{10}$' then return json_build_object('ok', false, 'erro', 'cpf'); end if;
  if length(regexp_replace(coalesce(novo ->> 'telefone', ''), '\D', '', 'g')) < 10 then return json_build_object('ok', false, 'erro', 'telefone'); end if;
  if length(palavra) < 4 then return json_build_object('ok', false, 'erro', 'palavra'); end if;
  if coalesce(p_dados ->> 'aceite', '') <> 'true' then return json_build_object('ok', false, 'erro', 'aceite'); end if;

  novo := novo || jsonb_build_object(
    'palavraChave', palavra,
    'palavraChaveEm', to_char(now() at time zone 'America/Belem', 'YYYY-MM-DD'),
    'conferirCadastro', true,
    'cadastroPeloCliente', jsonb_build_object('em', now(), 'ficha', p_token::text),
    'consentimentoLgpd', jsonb_build_object('em', now(), 'texto', 'Autorizo o escritório a usar estes dados para cuidar dos meus processos e falar comigo.'));

  -- cliente: o do link; senão, o que já tem o mesmo CPF; senão, um novo
  cid := f.cliente_id;
  if cid is not null and not exists (select 1 from public.clientes where id = cid) then cid := null; end if;
  if cid is null then
    select id into cid from public.clientes
     where regexp_replace(coalesce(dados ->> 'cpf', ''), '\D', '', 'g') = cpf_dig
     order by criado_em limit 1;
  end if;
  if cid is null then
    insert into public.clientes (dados) values (novo) returning id into cid;
  else
    update public.clientes set dados = dados || novo where id = cid;
  end if;

  -- processo do link: liga o cliente, se o processo ainda não tem outro cliente
  if f.processo_id is not null then
    update public.processos set dados = dados || jsonb_build_object('clienteId', cid::text)
     where id = f.processo_id and coalesce(dados ->> 'clienteId', '') in ('', cid::text);
    ligado := found;
  end if;

  update public.fichas set usado_em = now(), cliente_salvo = cid where token = p_token;
  return json_build_object('ok', true, 'nome', split_part(novo ->> 'nome', ' ', 1), 'processo_ligado', ligado);
end $$;
revoke all on function public.ficha_enviar(uuid, jsonb) from public;
grant execute on function public.ficha_enviar(uuid, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Cópia dos arquivos no Google Drive (robo/drive.py)
-- O robô guarda aqui o que já copiou e o endereço de cada pasta no Drive.
-- A equipe só lê (para o botão "Abrir pasta no Google Drive"); quem grava
-- é o robô, com a chave secreta.
-- ---------------------------------------------------------------------
create table if not exists public.drive_pastas (
  chave          text primary key,   -- raiz, cli:<id>, proc:<id>, pes:<id>, env:<id>, esc:<id>
  drive_id       text not null,
  nome           text,
  atualizado_em  timestamptz not null default now()
);
create table if not exists public.drive_sync (
  caminho     text primary key,      -- <bucket>:<caminho no Storage>
  drive_id    text,
  pasta_id    text,
  cliente_id  uuid,
  nome        text,
  enviado_em  timestamptz,
  erro        text,
  tentativas  int not null default 0
);
alter table public.drive_pastas enable row level security;
alter table public.drive_sync enable row level security;
drop policy if exists leitura on public.drive_pastas;
create policy leitura on public.drive_pastas for select to authenticated using (public.autorizado());
drop policy if exists leitura on public.drive_sync;
create policy leitura on public.drive_sync for select to authenticated using (public.autorizado());
revoke all on public.drive_pastas, public.drive_sync from anon;
revoke insert, update, delete on public.drive_pastas, public.drive_sync from authenticated;
grant select on public.drive_pastas, public.drive_sync to authenticated;
grant all on public.drive_pastas, public.drive_sync to service_role;

create or replace function public.drive_pendentes(p_limite int default 150)
returns table (bucket text, caminho text, tamanho bigint, tipo text, criado_em timestamptz, total bigint)
language sql stable security definer
set search_path = public, storage
as $$
  select o.bucket_id::text, o.name::text, coalesce((o.metadata ->> 'size')::bigint, 0), o.metadata ->> 'mimetype',
         o.created_at, count(*) over ()
    from storage.objects o
   where o.bucket_id in ('arquivos', 'envios')
     and o.name not like '%.emptyFolderPlaceholder'
     and not exists (select 1 from public.drive_sync s
                      where s.caminho = o.bucket_id || ':' || o.name
                        and (s.drive_id is not null or s.tentativas >= 3))
   order by o.created_at
   limit greatest(1, least(p_limite, 1000));
$$;
create or replace function public.drive_falhou(p_caminho text, p_erro text)
returns void
language sql security definer
set search_path = public
as $$
  insert into public.drive_sync (caminho, erro, tentativas) values (p_caminho, left(p_erro, 300), 1)
  on conflict (caminho) do update set erro = excluded.erro, tentativas = public.drive_sync.tentativas + 1
   where public.drive_sync.drive_id is null;
$$;
revoke all on function public.drive_pendentes(int) from public, anon, authenticated;
revoke all on function public.drive_falhou(text, text) from public, anon, authenticated;
grant execute on function public.drive_pendentes(int) to service_role;
grant execute on function public.drive_falhou(text, text) to service_role;

-- ---------------------------------------------------------------------
-- Captação: contatos que chegam pelas páginas públicas (previdenciario.html
-- e criminal.html), pelo Instagram, por indicação etc. O visitante só envia,
-- nunca lê. A equipe conduz o contato até o contrato na aba Captação.
-- ---------------------------------------------------------------------
create table if not exists public.contatos (
  id             uuid primary key default gen_random_uuid(),
  dados          jsonb not null default '{}'::jsonb,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index if not exists contatos_criado_em on public.contatos (criado_em);
alter table public.contatos enable row level security;
drop policy if exists ler on public.contatos;
drop policy if exists criar on public.contatos;
drop policy if exists alterar on public.contatos;
drop policy if exists excluir on public.contatos;
create policy ler on public.contatos for select to authenticated using (public.autorizado());
create policy criar on public.contatos for insert to authenticated with check (public.autorizado());
create policy alterar on public.contatos for update to authenticated using (public.autorizado()) with check (public.autorizado());
create policy excluir on public.contatos for delete to authenticated using (public.eh_gestor());
revoke all on public.contatos from anon;
grant select, insert, update, delete on public.contatos to authenticated;
drop trigger if exists historico on public.contatos;
create trigger historico after insert or update or delete on public.contatos for each row execute function public.registrar_historico();

create or replace function public.contato_enviar(p_dados jsonb)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  v_nome text; v_fone text; v_area text;
begin
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then return json_build_object('ok', false, 'erro', 'dados'); end if;
  -- campo invisível na página: só robô de spam preenche
  if btrim(coalesce(p_dados ->> 'empresa', '')) <> '' then return json_build_object('ok', true); end if;
  v_nome := left(btrim(coalesce(p_dados ->> 'nome', '')), 120);
  v_fone := regexp_replace(coalesce(p_dados ->> 'telefone', ''), '\D', '', 'g');
  if length(v_fone) in (12, 13) and v_fone like '55%' then v_fone := substr(v_fone, 3); end if;
  v_area := coalesce(p_dados ->> 'area', '');
  if length(v_nome) < 2 then return json_build_object('ok', false, 'erro', 'nome'); end if;
  if length(v_fone) not in (10, 11) then return json_build_object('ok', false, 'erro', 'telefone'); end if;
  if v_area not in ('Previdenciário', 'Criminal') then return json_build_object('ok', false, 'erro', 'area'); end if;
  if coalesce(p_dados ->> 'aceite', '') <> 'true' then return json_build_object('ok', false, 'erro', 'aceite'); end if;
  -- mesmo telefone e área nas últimas 12 horas: não repete o contato
  if exists (select 1 from public.contatos where criado_em > now() - interval '12 hours'
              and dados ->> 'telefone' = v_fone and dados ->> 'area' = v_area) then
    return json_build_object('ok', true);
  end if;
  -- trava contra enxurrada de envios falsos
  if (select count(*) from public.contatos where criado_em > now() - interval '1 hour' and dados ->> 'pelaPagina' = 'true') >= 40 then
    return json_build_object('ok', false, 'erro', 'muitos');
  end if;
  insert into public.contatos (dados) values (jsonb_build_object(
    'nome', v_nome, 'telefone', v_fone, 'area', v_area,
    'assunto', left(btrim(coalesce(p_dados ->> 'assunto', '')), 120),
    'cidade', left(btrim(coalesce(p_dados ->> 'cidade', '')), 80),
    'origem', left(btrim(coalesce(p_dados ->> 'origem', '')), 60),
    'campanha', left(btrim(coalesce(p_dados ->> 'campanha', '')), 80),
    'urgente', coalesce(p_dados ->> 'urgente', '') = 'true',
    'etapa', 'novo', 'pelaPagina', true,
    'consentimentoLgpd', jsonb_build_object('em', now(), 'texto', 'Autorizo o escritório a usar estes dados para responder ao meu contato.')));
  return json_build_object('ok', true);
end $$;
revoke all on function public.contato_enviar(jsonb) from public;
grant execute on function public.contato_enviar(jsonb) to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'contatos') then
    alter publication supabase_realtime add table public.contatos;
  end if;
end $$;

-- e-mail do primeiro gestor (troque antes de rodar)
insert into public.acesso (email, gestor) values ('SEU-EMAIL-AQUI@gmail.com', true)
on conflict do nothing;

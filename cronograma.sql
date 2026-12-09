-- =======================================================
-- Cronograma da obra e curva ABC (2026-12-09)
--
-- Correr uma vez no SQL Editor do Supabase. Pode correr-se outra vez.
--
-- 1. obra_servicos (os pacotes): o que é preciso para pôr cada pacote no
--    tempo. A data de fim prevista já existia; juntam-se o início, os dias
--    da equipa, de onde vêm esses dias e a quantidade que o orçamento diz.
--      base_dias  biblioteca  quantidade ÷ rendimento da Biblioteca
--                 estimado    o assistente estimou (sem quantidade ou sem
--                             serviço parecido na Biblioteca)
--                 manual      o Alcindo escreveu os dias
--      em_paralelo            começa ao mesmo tempo que o pacote anterior
--                             (ex.: redes por subempreiteiros)
-- 2. tarefas: a tarefa do Planeamento pode vir de um pacote. As que o
--    cronograma propõe ficam "proposta" (a tracejado) até serem aprovadas.
-- =======================================================

-- ---------- 1. Pacotes no tempo ----------
alter table obra_servicos add column if not exists data_inicio_prevista  date;
alter table obra_servicos add column if not exists dias_previstos        numeric(6,1);
alter table obra_servicos add column if not exists base_dias             text;
alter table obra_servicos add column if not exists quantidade            numeric(12,2);
alter table obra_servicos add column if not exists unidade               text;
alter table obra_servicos add column if not exists biblioteca_servico_id uuid references biblioteca_servicos(id) on delete set null;
alter table obra_servicos add column if not exists em_paralelo           boolean not null default false;

alter table obra_servicos drop constraint if exists obra_servicos_base_dias_check;
alter table obra_servicos add constraint obra_servicos_base_dias_check
    check (base_dias is null or base_dias in ('biblioteca', 'estimado', 'manual'));
alter table obra_servicos drop constraint if exists obra_servicos_dias_previstos_check;
alter table obra_servicos add constraint obra_servicos_dias_previstos_check
    check (dias_previstos is null or dias_previstos >= 0);

-- ---------- 2. Tarefas ligadas ao pacote ----------
alter table tarefas add column if not exists obra_servico_id uuid references obra_servicos(id) on delete set null;
alter table tarefas add column if not exists proposta        boolean not null default false;
create index if not exists idx_tarefas_obra_servico on tarefas(obra_servico_id);

-- O PostgREST tem de ver as colunas novas logo
notify pgrst, 'reload schema';

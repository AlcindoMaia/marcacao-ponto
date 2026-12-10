-- =======================================================
-- Cronograma: pacotes à espera de uma data (2026-12-10)
--
-- Correr uma vez no SQL Editor do Supabase. Pode correr-se outra vez.
-- Precisa do cronograma.sql (já corrido a 2026-12-10).
--
-- Um pacote pode depender de uma coisa de fora da equipa: a entrega de um
-- material (ex.: painel sanduíche), uma licença, um subempreiteiro. Não
-- começa antes dessa data, e quando a data muda o cronograma recalcula o
-- que vem depois.
--   espera_por         de que está à espera (texto livre)
--   espera_data        o dia em que chega / fica resolvido (vazio = por saber)
--   espera_confirmada  o fornecedor confirmou a data
-- =======================================================

alter table obra_servicos add column if not exists espera_por        text;
alter table obra_servicos add column if not exists espera_data       date;
alter table obra_servicos add column if not exists espera_confirmada boolean not null default false;

-- O PostgREST tem de ver as colunas novas logo
notify pgrst, 'reload schema';

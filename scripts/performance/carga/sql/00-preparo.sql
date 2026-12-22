-- Gerador de carga do MAIKE — preparo. Só roda em banco LOCAL e descartável (nome com "perf"), nunca em produção.
-- Variáveis (psql -v): n_cli, n_emp (empresas no total), n_cab, n_usr, n_mov. Ver gerar.mjs.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN
  IF current_database() !~ 'perf' THEN RAISE EXCEPTION 'recusado: o banco % não tem "perf" no nome', current_database(); END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('supabase_admin','authenticator','supabase_auth_admin')) THEN RAISE EXCEPTION 'recusado: parece um banco hospedado'; END IF;
  IF EXISTS (SELECT 1 FROM "Cliente") THEN RAISE EXCEPTION 'recusado: o banco já tem dados'; END IF;
END $$;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
DROP SCHEMA IF EXISTS gerador CASCADE; CREATE SCHEMA gerador;
-- id com o tamanho real do cuid (25 caracteres), determinístico e em ordem de criação.
CREATE FUNCTION gerador.id(p text, n bigint) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$f$ SELECT 'c' || rpad(p, 3, '0') || lpad(n::text, 9, '0') || left(md5(p || n::text), 12) $f$;
-- instante do fato i de n, espalhado em 3 anos terminando em 2026-12-20.
CREATE FUNCTION gerador.quando(i bigint, n bigint) RETURNS timestamp LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$f$ SELECT date_trunc('milliseconds', timestamp '2023-12-21' + (i::float8 / greatest(n, 1)) * interval '1095 days') $f$;

CREATE TABLE gerador.empresa AS
SELECT e, ((e - 1) / (:n_emp / :n_cli)) + 1 AS c, gerador.id('emp', e) AS empresa_id,
       gerador.id('cli', ((e - 1) / (:n_emp / :n_cli)) + 1) AS cliente_id
  FROM generate_series(1, :n_emp) e;
-- Peso: o cliente 1 é o "cliente grande" e recebe 3x os fatos de cada fazenda (tenant desigual, como na vida real).
CREATE TABLE gerador.vaga AS
SELECT (row_number() OVER (ORDER BY k, e))::int - 1 AS vaga, e, c, empresa_id, cliente_id
  FROM gerador.empresa, generate_series(1, 3) k WHERE k = 1 OR (c = 1 AND :n_cli > 1);
CREATE UNIQUE INDEX ON gerador.vaga (vaga);
CREATE TABLE gerador.param AS SELECT (SELECT count(*)::int FROM gerador.vaga) AS vagas, :n_mov::int AS n_mov, 45 AS areas, 3 AS pos_area, 60 AS produtos, 3 AS locais, 15 AS bens;
ANALYZE gerador.vaga; ANALYZE gerador.empresa;

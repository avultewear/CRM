-- Segurança (checklist dos 14 pontos). Migrações só acrescentam.

-- Sobe a cada troca de senha: o token da sessão guarda o número e deixa de valer quando ele muda.
ALTER TABLE usuario ADD COLUMN versao_sessao integer NOT NULL DEFAULT 1;

-- Tentativas de login por e-mail. Fica no banco para valer entre servidores e depois de um reinício.
-- A chave é o resumo SHA-256 do e-mail: a tabela não guarda e-mails digitados por engano.
CREATE TABLE tentativa_login (
  chave         text PRIMARY KEY,
  quantos       integer NOT NULL DEFAULT 1,
  ate           timestamptz NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tentativa_login_ate_idx ON tentativa_login (ate);

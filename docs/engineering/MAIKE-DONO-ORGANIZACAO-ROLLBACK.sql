-- Reversão operacional da migration 20261217200000_dono_organizacao (NÃO executada em produção; fora do caminho do deploy).
-- Só remove a coluna anulável; nenhum outro dado depende dela até o service do dono ser publicado. Antes de rodar, o
-- código que lê "Cliente"."dono_usuario_id" precisa estar fora do ar (senão o login e o MAIKE Admin respondem 500).
-- Depois, apague a linha da migration em "_prisma_migrations" apenas se a pasta também sair do repositório.
ALTER TABLE "Cliente" DROP COLUMN IF EXISTS "dono_usuario_id";

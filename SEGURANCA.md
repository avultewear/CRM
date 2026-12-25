# Segurança do sistema

Checklist de 14 pontos aplicado a este repositório em 25/12/2026. Regra para toda etapa nova: **auditar → priorizar → corrigir → testar → revisar**.
Um ponto só é "Seguro" com evidência no código e teste. Sem como verificar, o status é "Inconclusivo".

| # | Ponto | Status | Onde está a proteção |
| --- | --- | --- | --- |
| 01 | Área administrativa | Seguro | `papeis.ts` (matriz única), `autenticar` e `exigir` em cada rota da API |
| 02 | Troca de ID | Corrigido | `carregar` e `carregarCliente` conferem o dono; o cadastro de lead não devolve mais dados de cliente de outra pessoa |
| 03 | Chave no navegador | Seguro | token em cookie `httpOnly`; o token da Meta fica cifrado no banco; o repasse `/api/px` recusa `auth` e `rotinas` |
| 04 | Alteração de preço | Parcial | total e desconto calculados no servidor e venda confirmada por Sócio; ver "Falta" |
| 05 | Pedido falso | Corrigido | trava na oportunidade e índice único: uma venda aguardando por vez |
| 06 | Pagamento falso | Corrigido | só Sócio confirma; confirmar, recusar, liberar e pagar valem uma vez, mesmo com cliques simultâneos |
| 07 | Cupom e limites | Corrigido | cupom conferido no servidor (vale por tempo, decisão dos Sócios); teto de comissão e trocas resistem a pedidos simultâneos |
| 08 | Virar admin | Corrigido | papel lido do banco a cada pedido; JWT só HS256; trocar a senha derruba as sessões antigas |
| 09 | Código e senha | Corrigido | 8 tentativas por e-mail, contadas no banco antes da conferência; bloqueio na auditoria; tempo de resposta igual para e-mail inexistente |
| 10 | Prompt injection | Não aplicável | o sistema ainda não usa IA |
| 11 | Script em campos (XSS) | Corrigido | React escapa a saída; CSP com nonce em `apps/web/middleware.ts` |
| 12 | Envio de arquivo | Não aplicável | não há envio de arquivo |
| 13 | Segredo no Git | Corrigido | histórico sem segredos; `.gitignore` cobre todo `.env.*`; gitleaks no CI; o servidor não sobe com segredo de exemplo |
| 14 | Consulta indevida ao banco | Seguro | consultas com parâmetros (Kysely) e filtro por dono em cada rota |

Testes: `apps/api/testes/seguranca.test.ts`, no CI a cada pull request.

## Falta, por etapa

- **Etapa 2 (Estoque e loja).** O preço de tabela da venda direta ainda é digitado. Com o catálogo, o servidor busca o preço pela peça e ignora o que vier da tela.
- **Pagamento online (Mercado Pago).** O pedido só vira pago com aviso assinado do provedor, conferido servidor a servidor e processado uma vez só (guardar o id do evento).
- **Envio de fotos.** Conferir os bytes reais, reprocessar a imagem, limitar tamanho e servir de outro domínio.
- **Recursos de IA.** Conteúdo de cliente é dado, nunca instrução; ação crítica espera aprovação de uma pessoa.

## Antes de publicar

- [ ] Segredos novos, gerados com `openssl rand -base64 48`, só nas variáveis da hospedagem.
- [ ] HTTPS ligado e `SEM_HTTPS` ausente.
- [ ] API acessível só pelo servidor das telas, com limite de pedidos por IP na hospedagem (o limite do sistema é por e-mail).
- [ ] Usuário do banco sem permissão de administrador para a API; as migrações rodam com outro usuário.
- [ ] Pessoas de teste do `semear` desativadas.
- [ ] Cópia de segurança do banco testada e plano para voltar à versão anterior.

import { z } from 'zod';

// Os valores de exemplo estão no repositório: quem os usasse em produção teria um segredo público.
const semExemplo = (nome: string, minimo: number) => z.string()
  .min(minimo, `${nome} precisa de pelo menos ${minimo} caracteres. Gere com: openssl rand -base64 48`)
  .refine((v) => !v.startsWith('troque-'), `${nome} ainda está com o valor de exemplo. Gere um com: openssl rand -base64 48`);

const ESQUEMA = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SEGREDO: semExemplo('JWT_SEGREDO', 32),
  PORTA: z.coerce.number().default(4000),
  ORIGEM_WEB: z.string().default('http://localhost:3000'),
  // Segredo das rotinas automáticas (cron externo). Sem ele, as rotas de rotina ficam desligadas.
  ROTINA_SEGREDO: semExemplo('ROTINA_SEGREDO', 16).optional(),
  // Chave que cifra o token da Meta no banco. Sem ela, a conexão com a conta de anúncios fica desligada.
  META_CHAVE: semExemplo('META_CHAVE', 32).optional(),
  META_API_VERSAO: z.string().regex(/^v\d+\.\d$/).optional(),
});

/** Confere as variáveis de ambiente. Falha ao subir é melhor do que subir com segredo fraco. */
export const validarAmbiente = (variaveis: Record<string, string | undefined>) => ESQUEMA.parse(variaveis);

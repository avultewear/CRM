import { timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { Selectable } from 'kysely';
import type { Banco, TabelaUsuario } from './banco.js';

export type Usuario = Selectable<TabelaUsuario>;
export type Pedido = Request & { usuario: Usuario };

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string, public extra?: Record<string, unknown>) {
    super(mensagem);
  }
}

/** Quando dois pedidos chegam juntos, só o primeiro muda a linha. O segundo cai aqui e a transação é desfeita. */
export function exigirMudanca(r: { numUpdatedRows: bigint }, mensagem: string) {
  if (r.numUpdatedRows === 0n) throw new ErroHttp(409, mensagem);
}

/** Compara o segredo das rotinas sem revelar, pelo tempo de resposta, quanto dele está certo. */
export function segredoConfere(enviado: unknown, esperado: string | undefined): boolean {
  const a = Buffer.from(typeof enviado === 'string' ? enviado : '');
  const b = Buffer.from(esperado ?? '');
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export interface LinhaAuditoria {
  entidade: string;
  entidadeId: string;
  acao: string;
  campo?: string;
  de?: unknown;
  para?: unknown;
  autorId: string | null;
}

/** O que cada módulo de rotas recebe do app: banco, login, permissão e auditoria. */
export interface Ferramentas {
  db: Banco;
  rota: (fn: (req: Pedido, res: Response) => Promise<unknown>) => RequestHandler;
  autenticar: RequestHandler;
  exigir: (permissao: string) => RequestHandler;
  auditar: (banco: Banco, linhas: LinhaAuditoria[]) => Promise<void>;
}

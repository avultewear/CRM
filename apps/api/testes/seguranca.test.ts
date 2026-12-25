import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { criarApp } from '../src/app.js';
import { abrirBanco, comoJson, type Banco } from '../src/banco.js';
import { validarAmbiente } from '../src/ambiente.js';
import { PAPEIS, type Papel } from '../src/papeis.js';
import prepararBanco, { URL_TESTE } from './preparar-banco.js';

/* Testes de regressão de segurança (checklist dos 14 pontos).
   Cada bloco traz o número do ponto. Os de corrida disparam pedidos ao mesmo tempo, de propósito.
   Dados fictícios: nenhuma pessoa, cliente ou CPF real. */

const SENHA = 'senha-de-teste-123';
const JWT = 'segredo-de-teste-com-32-caracteres!!';
const ROTINA = 'segredo-das-rotinas-de-teste-123';
let db: Banco;
let app: ReturnType<typeof criarApp>;
const token: Record<string, string> = {};
const id: Record<string, string> = {};
let fone = 31_90000_0000;
let nCpf = 0;

function cpfFicticio() {
  const base = String(300000000 + ++nCpf * 7919).slice(0, 9).split('').map(Number);
  const digito = (ds: number[]) => { const r = (ds.reduce((s, d, i) => s + d * (ds.length + 1 - i), 0) * 10) % 11; return r === 10 ? 0 : r; };
  const d1 = digito(base);
  return [...base, d1, digito([...base, d1])].join('');
}
const como = (quem: string) => ({ Authorization: `Bearer ${token[quem]}` });
const get = (quem: string, rota: string) => request(app).get(rota).set(como(quem));
const post = (quem: string, rota: string, corpo: object = {}) => request(app).post(rota).set(como(quem)).send(corpo);
const patch = (quem: string, rota: string, corpo: object) => request(app).patch(rota).set(como(quem)).send(corpo);
const entrar = (email: string, senha: string) => request(app).post('/auth/login').send({ email, senha });
/** Dispara n pedidos juntos e devolve os status em ordem crescente. */
const juntos = async (n: number, pedido: () => PromiseLike<{ status: number }>) =>
  (await Promise.all(Array.from({ length: n }, () => pedido()))).map((r) => r.status).sort();

async function lead(quem: string, extra: object = {}) {
  const r = await post(quem, '/oportunidades', { nome: 'Cliente Seguro', telefone: String(++fone), canal: 'WHATSAPP', origem: 'POST', ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.oportunidade as { id: string };
}
const itemDe = (preco: number, quantidade = 1) => [{ descricao: 'Peça de teste', quantidade, precoTabela: preco, preco }];
async function lancar(quem: string, preco: number, quantidade = 1) {
  const o = await lead(quem);
  const r = await post(quem, `/oportunidades/${o.id}/venda-direta`, { itens: itemDe(preco, quantidade), formaPagamento: 'PIX', cpf: cpfFicticio() });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}
async function definir(chave: string, valor: number) {
  await db.deleteFrom('parametro').where('chave', '=', chave).execute();
  await db.insertInto('parametro').values({ chave, valor: comoJson(valor) }).execute();
}

beforeAll(async () => {
  await prepararBanco();
  db = abrirBanco(URL_TESTE);
  app = criarApp({ db, jwtSegredo: JWT, origemWeb: 'http://localhost:3000', rotinaSegredo: ROTINA });
  const senhaHash = await bcrypt.hash(SENHA, 10);
  const pessoas: Array<[string, Papel, boolean]> = [
    ['socio', 'SOCIO', false], ['gerente', 'GERENTE', false], ['ana', 'VENDEDOR', true], ['bia', 'VENDEDOR', true],
    ['influ', 'INFLUENCIADOR', false], ['social', 'SOCIAL_MEDIA', false], ['trafego', 'GESTOR_TRAFEGO', false],
  ];
  for (const [nome, papel, vende] of pessoas) {
    const email = `s-${nome}@teste.local`;
    id[nome] = (await db.insertInto('usuario').values({ nome: `S ${nome}`, email, senhaHash, papel, vende }).returning('id').executeTakeFirstOrThrow()).id;
    token[nome] = (await entrar(email, SENHA)).body.token;
  }
});
afterAll(async () => { await db.destroy(); });

describe('01 · área administrativa', () => {
  const RESTRITAS = ['/auditoria', '/financeiro/resumo', '/custos', '/parametros'];
  test('sem sessão, toda rota de negócio responde 401', async () => {
    for (const rota of [...RESTRITAS, '/equipe', '/oportunidades', '/clientes', '/vendas-diretas', '/trafego', '/painel/hoje', '/reunioes']) {
      expect((await request(app).get(rota)).status, rota).toBe(401);
    }
  });
  test('as telas dos Sócios respondem 403 para todos os outros papéis', async () => {
    for (const quem of ['gerente', 'ana', 'influ', 'social', 'trafego']) {
      for (const rota of RESTRITAS) expect((await get(quem, rota)).status, `${quem} ${rota}`).toBe(403);
    }
  });
});

describe('02 · troca de ID', () => {
  test('uma vendedora não lê nem altera lead, cliente ou venda de outra', async () => {
    const o = await lead('ana');
    const dono = await db.selectFrom('oportunidade').select('clienteId').where('id', '=', o.id).executeTakeFirstOrThrow();
    expect((await get('bia', `/oportunidades/${o.id}`)).status).toBe(404);
    expect((await patch('bia', `/oportunidades/${o.id}`, { interesse: 'invadido' })).status).toBe(404);
    expect((await patch('bia', `/clientes/${dono.clienteId}`, { nome: 'invadido' })).status).toBe(404);
    expect((await get('bia', `/clientes/${dono.clienteId}/ficha`)).status).toBe(404);
  });
  test('digitar o telefone do cliente de outra vendedora não revela os dados dele', async () => {
    const telefone = String(++fone);
    const o = await lead('ana', { nome: 'Nome Reservado', telefone });
    const { clienteId } = await db.selectFrom('oportunidade').select('clienteId').where('id', '=', o.id).executeTakeFirstOrThrow();
    await patch('ana', `/clientes/${clienteId}`, { email: 'reservado@teste.local', cpf: cpfFicticio() });
    const r = await post('bia', '/oportunidades', { nome: 'Chute', telefone, canal: 'WHATSAPP', origem: 'POST' });
    expect(r.status).toBe(201);
    expect(r.body.comOutraPessoa).toBe(true);
    expect(r.body.oportunidade.vendedorNome).toBe('S ana');
    const texto = JSON.stringify(r.body);
    expect(texto).not.toContain('Nome Reservado');
    expect(texto).not.toContain('reservado@teste.local');
    expect(texto).not.toContain('***');
  });
});

describe('05 e 06 · pedido e pagamento sob cliques simultâneos', () => {
  test('lançar a mesma venda várias vezes juntas cria uma só', async () => {
    const o = await lead('ana');
    // O CPF já no cadastro: sem ele, a gravação do CPF serializaria os pedidos e esconderia a falha.
    const { clienteId } = await db.selectFrom('oportunidade').select('clienteId').where('id', '=', o.id).executeTakeFirstOrThrow();
    await patch('ana', `/clientes/${clienteId}`, { cpf: cpfFicticio() });
    const corpo = { itens: itemDe(100), formaPagamento: 'PIX' };
    expect(await juntos(6, () => post('ana', `/oportunidades/${o.id}/venda-direta`, corpo))).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await db.selectFrom('vendaDireta').select('id').where('oportunidadeId', '=', o.id).execute()).toHaveLength(1);
  });
  test('confirmar a mesma venda várias vezes juntas gera as comissões uma vez só', async () => {
    await definir('comissao_vendedor_pct', 10);
    await definir('prolabore_pct', 20);
    const v = await lancar('ana', 100);
    expect(await juntos(6, () => post('socio', `/vendas-diretas/${v}/confirmar`))).toEqual([200, 409, 409, 409, 409, 409]);
    const ganhos = await db.selectFrom('ganho').select('tipo').where('vendaDiretaId', '=', v).execute();
    expect(ganhos.map((g) => g.tipo).sort()).toEqual(['COMISSAO_VENDEDOR', 'PRO_LABORE']);
  });
  test('confirmar e recusar ao mesmo tempo: só uma decisão vale', async () => {
    for (let i = 0; i < 4; i++) {
      const v = await lancar('ana', 50);
      const r = await Promise.all([post('socio', `/vendas-diretas/${v}/confirmar`), post('socio', `/vendas-diretas/${v}/recusar`, { motivo: 'teste de corrida' })]);
      expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
      const { situacao } = await db.selectFrom('vendaDireta').select('situacao').where('id', '=', v).executeTakeFirstOrThrow();
      expect(situacao).toBe(r[0].status === 200 ? 'CONFIRMADA' : 'CANCELADA');
      expect(await db.selectFrom('ganho').select('id').where('vendaDiretaId', '=', v).execute()).toHaveLength(situacao === 'CONFIRMADA' ? 2 : 0);
    }
  });
  test('só Sócio confirma pagamento', async () => {
    const v = await lancar('ana', 70);
    for (const quem of ['ana', 'gerente', 'influ']) expect((await post(quem, `/vendas-diretas/${v}/confirmar`)).status, quem).toBe(403);
  });
  test('liberar e pagar a mesma comissão várias vezes juntas registra uma vez', async () => {
    const v = await lancar('ana', 80);
    await post('socio', `/vendas-diretas/${v}/confirmar`);
    const g = await db.selectFrom('ganho').select('id').where('vendaDiretaId', '=', v).where('tipo', '=', 'COMISSAO_VENDEDOR').executeTakeFirstOrThrow();
    expect(await juntos(5, () => post('socio', `/ganhos/${g.id}/liberar`))).toEqual([200, 409, 409, 409, 409]);
    expect(await juntos(5, () => post('socio', `/ganhos/${g.id}/pagar`))).toEqual([200, 409, 409, 409, 409]);
    const pagos = await db.selectFrom('auditoria').select('id').where('entidadeId', '=', g.id).where('acao', '=', 'pagar').execute();
    expect(pagos).toHaveLength(1);
  });
});

describe('07 · limites usados muitas vezes', () => {
  test('o teto mensal de comissão vale mesmo com vendas confirmadas juntas', async () => {
    await definir('comissao_vendedor_pct', 10);
    await definir('comissao_vendedor_teto', 25);
    const vendas: string[] = [];
    for (let i = 0; i < 5; i++) vendas.push(await lancar('bia', 100));
    await Promise.all(vendas.map((v) => post('socio', `/vendas-diretas/${v}/confirmar`)));
    const linhas = await db.selectFrom('ganho').select('valor').where('usuarioId', '=', id.bia).execute();
    expect(linhas.reduce((s, l) => s + Number(l.valor), 0)).toBe(25);
  });
  test('pedir a troca da mesma peça várias vezes juntas não passa da quantidade vendida', async () => {
    const v = await lancar('ana', 60);
    await post('socio', `/vendas-diretas/${v}/confirmar`);
    const corpo = { item: 'Peça de teste', quantidade: 1, motivo: 'TAMANHO' };
    expect(await juntos(5, () => post('ana', `/vendas-diretas/${v}/trocas`, corpo))).toEqual([201, 409, 409, 409, 409]);
    const t = await db.selectFrom('troca').select('id').where('vendaDiretaId', '=', v).executeTakeFirstOrThrow();
    expect(await juntos(4, () => post('socio', `/trocas/${t.id}/receber`, { estado: 'BOM' }))).toEqual([200, 409, 409, 409]);
    expect(await juntos(4, () => post('socio', `/trocas/${t.id}/resolver`, { resolucao: 'VALOR_DEVOLVIDO' }))).toEqual([200, 409, 409, 409]);
  });
});

describe('08 · virar admin', () => {
  test('campos de papel no login são ignorados', async () => {
    const r = await request(app).post('/auth/login').send({ email: 's-ana@teste.local', senha: SENHA, papel: 'SOCIO', isAdmin: true });
    expect(r.body.usuario.papel).toBe('VENDEDOR');
  });
  test('token adulterado, sem assinatura ou de outro segredo é recusado', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const falsos = [
      `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: id.socio })}.`,
      jwt.sign({ sub: id.socio }, 'outro-segredo-qualquer-com-32-letras!'),
      jwt.sign({ sub: id.socio }, JWT, { algorithm: 'HS512' }),
    ];
    for (const t of falsos) expect((await request(app).get('/auditoria').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });
  test('Gerente não vira Sócio, não cria Sócio e não troca a senha de um', async () => {
    expect((await patch('gerente', `/equipe/${id.gerente}`, { papel: 'SOCIO' })).status).toBe(403);
    expect((await patch('gerente', `/equipe/${id.socio}`, { senha: 'senha-nova-123' })).status).toBe(403);
    expect((await post('gerente', '/equipe', { nome: 'Falso', email: 'falso@teste.local', senha: 'senha-nova-123', papel: 'SOCIO' })).status).toBe(403);
    for (const papel of PAPEIS) expect((await patch('ana', `/equipe/${id.ana}`, { papel })).status).toBe(403);
  });
  test('trocar a senha derruba as sessões abertas com a senha antiga', async () => {
    const senhaHash = await bcrypt.hash(SENHA, 4);
    const u = await db.insertInto('usuario').values({ nome: 'Sessão', email: 's-sessao@teste.local', senhaHash, papel: 'VENDEDOR' }).returning('id').executeTakeFirstOrThrow();
    const velho = (await entrar('s-sessao@teste.local', SENHA)).body.token;
    const eu = (t: string) => request(app).get('/auth/eu').set('Authorization', `Bearer ${t}`);
    expect((await eu(velho)).status).toBe(200);
    expect((await patch('socio', `/equipe/${u.id}`, { senha: 'outra-senha-456' })).status).toBe(200);
    expect((await eu(velho)).status).toBe(401);
    expect((await eu((await entrar('s-sessao@teste.local', 'outra-senha-456')).body.token)).status).toBe(200);
  });
});

describe('09 · adivinhação de senha', () => {
  const novo = async (nome: string) => {
    await db.insertInto('usuario').values({ nome, email: `${nome}@teste.local`, senhaHash: await bcrypt.hash(SENHA, 4), papel: 'VENDEDOR' }).execute();
    return `${nome}@teste.local`;
  };
  test('tentativas disparadas juntas também contam para o bloqueio', async () => {
    const email = await novo('s-rajada');
    const s = await juntos(20, () => entrar(email, 'errada-errada'));
    expect(s.filter((x) => x === 401)).toHaveLength(8);
    expect(s.filter((x) => x === 429)).toHaveLength(12);
  });
  test('o bloqueio sobrevive a um reinício e vale entre servidores', async () => {
    const email = await novo('s-reinicio');
    for (let i = 0; i < 8; i++) await entrar(email, 'errada-errada');
    const outro = criarApp({ db, jwtSegredo: JWT, origemWeb: 'http://localhost:3000' });
    expect((await request(outro).post('/auth/login').send({ email, senha: SENHA })).status).toBe(429);
  });
  test('o bloqueio fica na auditoria, sem a senha tentada', async () => {
    const email = await novo('s-auditada');
    for (let i = 0; i < 10; i++) await entrar(email, 'senha-tentada-xyz');
    const u = await db.selectFrom('usuario').select('id').where('email', '=', email).executeTakeFirstOrThrow();
    const linhas = await db.selectFrom('auditoria').selectAll().where('entidadeId', '=', u.id).where('acao', '=', 'bloquear_login').execute();
    expect(linhas).toHaveLength(1);
    expect(JSON.stringify(linhas)).not.toContain('senha-tentada-xyz');
  });
  test('a demora da resposta não revela se o e-mail existe', async () => {
    const medir = async (email: string) => { const t = performance.now(); await entrar(email, 'errada-errada'); return performance.now() - t; };
    const meio = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
    const existe: number[] = []; const naoExiste: number[] = [];
    for (let i = 0; i < 5; i++) { existe.push(await medir('s-trafego@teste.local')); naoExiste.push(await medir('ninguem@teste.local')); }
    expect(meio(naoExiste)).toBeGreaterThan(meio(existe) * 0.5);
  });
});

describe('03 e 13 · segredos', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_SEGREDO: 'k'.repeat(40) };
  test('o servidor não sobe com o segredo de exemplo, que é público no repositório', () => {
    expect(() => validarAmbiente({ ...base, JWT_SEGREDO: 'troque-por-um-segredo-longo-e-aleatorio' })).toThrow(/exemplo/);
    expect(() => validarAmbiente({ ...base, ROTINA_SEGREDO: 'troque-por-outro-segredo-longo' })).toThrow(/exemplo/);
    expect(() => validarAmbiente({ ...base, META_CHAVE: 'troque-por-uma-chave-longa-com-32-caracteres-ou-mais' })).toThrow(/exemplo/);
  });
  test('segredo de sessão curto é recusado; um forte passa', () => {
    expect(() => validarAmbiente({ ...base, JWT_SEGREDO: 'curto-demais-1234' })).toThrow(/32/);
    expect(validarAmbiente(base).JWT_SEGREDO).toBe(base.JWT_SEGREDO);
  });
  test('nenhuma resposta traz hash de senha, e o erro não traz detalhe interno', async () => {
    for (const rota of ['/auth/eu', '/equipe']) expect((await get('socio', rota)).text).not.toMatch(/senhaHash|\$2[aby]\$/);
    const r = await get('socio', '/atendimento/funil?inicio=abc&fim=def');
    expect(r.status).toBe(400);
    expect(r.text).not.toMatch(/at .*\.ts|SELECT/);
  });
  test('rotinas recusam segredo errado', async () => {
    for (const rota of ['/rotinas/dia', '/rotinas/trafego']) {
      expect((await request(app).post(rota)).status).toBe(401);
      expect((await request(app).post(rota).set('x-rotina-segredo', `${ROTINA.slice(0, -1)}X`)).status).toBe(401);
    }
  });
});

describe('11 e 14 · entradas maliciosas', () => {
  test('texto com comando SQL é tratado como texto', async () => {
    const r = await get('ana', `/oportunidades?busca=${encodeURIComponent("' OR 1=1; DROP TABLE cliente; --")}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual([]);
    expect((await get('ana', `/oportunidades/${encodeURIComponent("1' OR '1'='1")}`)).status).toBe(404);
    expect((await db.selectFrom('cliente').select('id').limit(1).execute()).length).toBe(1);
  });
  test('a API responde só JSON, sem adivinhação de tipo e sem cache', async () => {
    await lead('ana', { nome: '<img src=x onerror=alert(1)>' });
    const r = await get('ana', '/oportunidades');
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});

import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import type { RespostaPendencia } from '../compartilhado/tipos.ts';
import { type Equipe, ErroEquipe, type Imagem } from './equipe.ts';
import type { Indice } from './indice.ts';
import { ehFuncionario, GRUPO_CONTA } from '../compartilhado/equipe.ts';
import { EXT_IMAGEM } from './vault.ts';

const inteiro = (v: unknown, padrao: number, max: number) => {
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : padrao;
};
const texto = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 300) : undefined);

/** Skills que atendem na sala da equipe. */

function lerImagens(v: unknown): Imagem[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 5) throw new ErroEquipe(400, 'Envie até 5 imagens.');
  return v.map((i) => {
    if (!Object.values(EXT_IMAGEM).includes(i?.tipo) || typeof i.dados !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(i.dados)) {
      throw new ErroEquipe(400, 'Use imagens PNG, JPG, WebP ou GIF.');
    }
    if (i.dados.length > 6_600_000) throw new ErroEquipe(400, 'Cada imagem pode ter até 5 MB.');
    return { tipo: i.tipo, dados: i.dados };
  });
}

function lerTexto(v: unknown, imagens: Imagem[]): string {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length > 100_000) throw new ErroEquipe(400, 'O pedido está longo demais.');
  if (!t && !imagens.length) throw new ErroEquipe(400, 'Escreva o pedido ou anexe uma imagem.');
  return t;
}

/** Formas de chamar a skill, da mais específica para a mais curta. */
export function comandosPossiveis(nome: string, daConta: boolean): string[] {
  return daConta ? [`anthropic-skills:${nome}`, `${nome}:${nome}`, nome] : [nome];
}

export interface App {
  servidor: FastifyInstance;
  avisar(evento?: 'mudou' | 'equipe'): void;
}

export function criarApp(indice: Indice, opcoes: { porta: number; estaticos?: string; equipe?: Equipe }): App {
  const servidor = Fastify({ logger: false, bodyLimit: 35 * 1024 * 1024 });
  servidor.removeContentTypeParser('text/plain');
  const hosts = new Set([`127.0.0.1:${opcoes.porta}`, `localhost:${opcoes.porta}`]);
  const ouvintes = new Set<(dados: string) => void>();

  servidor.addHook('onRequest', async (req, res) => {
    // Host conferido contra DNS rebinding; origem conferida contra pedidos de outros sites.
    const origem = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    const deFora =
      !hosts.has(req.headers.host ?? '') ||
      (origem !== undefined && !hosts.has(origem.replace(/^http:\/\//, ''))) ||
      (req.url.startsWith('/api') && site !== undefined && site !== 'same-origin' && site !== 'none');
    if (deFora) return res.code(403).send({ erro: 'Pedido recusado' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // Só a equipe recebe pedidos, e eles rodam o Claude: exige a origem do próprio site.
      if (req.method !== 'POST' || !req.url.startsWith('/api/equipe/')) return res.code(405).send({ erro: 'Somente leitura' });
      if (origem === undefined) return res.code(403).send({ erro: 'Pedido recusado' });
    }
    res.headers({
      'content-security-policy':
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin',
    });
    if (req.url.startsWith('/api')) res.header('cache-control', 'no-store');
  });

  servidor.get('/api/escritorio', () => indice.escritorio());

  servidor.get('/api/conversas', (req) => {
    const q = req.query as Record<string, unknown>;
    return indice.conversas({
      projeto: texto(q.projeto), mes: texto(q.mes), q: texto(q.q), pai: texto(q.pai),
      automaticas: q.automaticas === '1', limite: inteiro(q.limite, 50, 200), pular: inteiro(q.pular, 0, 1e6),
    });
  });

  servidor.get<{ Params: { id: string } }>('/api/conversas/:id', (req, res) =>
    indice.conversa(req.params.id) ?? res.code(404).send({ erro: 'Conversa não encontrada' }));

  servidor.get<{ Params: { id: string } }>('/api/conversas/:id/mensagens', (req) => {
    const q = req.query as Record<string, unknown>;
    return indice.mensagens(req.params.id, {
      depois: q.depois === undefined ? undefined : inteiro(q.depois, 0, Number.MAX_SAFE_INTEGER),
      antes: q.antes === undefined ? undefined : inteiro(q.antes, 0, Number.MAX_SAFE_INTEGER),
      limite: inteiro(q.limite, 150, 500),
    });
  });

  servidor.get<{ Params: { id: string } }>('/api/documentos/:id', (req, res) =>
    indice.documento(req.params.id) ?? res.code(404).send({ erro: 'Documento não encontrado' }));

  servidor.get<{ Params: { id: string } }>('/api/notas/:id', (req, res) =>
    indice.nota(req.params.id) ?? res.code(404).send({ erro: 'Nota não encontrada' }));

  servidor.get<{ Params: { id: string } }>('/api/anexos/:id', async (req, res) => {
    const caminho = indice.anexo(req.params.id);
    if (!caminho) return res.code(404).send({ erro: 'Imagem não encontrada' });
    return res.type(EXT_IMAGEM[path.extname(caminho).toLowerCase()]!).header('cache-control', 'private, max-age=300').send(await indice.acesso.bytes(caminho));
  });

  const equipe = opcoes.equipe;
  if (equipe) {
    type Tarefa = { Params: { id: string }; Body: Record<string, unknown> | null };
    servidor.setErrorHandler((e: Error & { statusCode?: number }, _req, res) => {
      const codigo = e instanceof ErroEquipe ? e.codigo : (e.statusCode ?? 500);
      if (codigo >= 500) console.error(e);
      return res.code(codigo).send({ erro: codigo >= 500 ? 'Algo falhou no servidor do escritório.' : codigo === 413 ? 'As imagens estão grandes demais.' : e.message });
    });
    servidor.get('/api/equipe', () => equipe.listar());
    servidor.get<{ Params: { id: string } }>('/api/equipe/tarefas/:id', (req, res) =>
      equipe.tarefa(req.params.id) ?? res.code(404).send({ erro: 'Conversa não encontrada' }));
    servidor.post<{ Body: Record<string, unknown> | null }>('/api/equipe/tarefas', (req) => {
      const b = req.body ?? {};
      const doc = indice.documento(String(b.funcionario));
      if (!doc || !ehFuncionario(doc)) throw new ErroEquipe(404, 'Funcionário não encontrado.');
      const projeto = b.projeto ? indice.escritorio().projetos.find((p) => p.id === b.projeto) : undefined;
      if (b.projeto && !(projeto && existsSync(projeto.cwd))) throw new ErroEquipe(400, 'A pasta desse projeto não existe mais.');
      const imagens = lerImagens(b.imagens);
      return equipe.pedir({ funcionario: doc.id, comandos: comandosPossiveis(doc.titulo, doc.grupo === GRUPO_CONTA), texto: lerTexto(b.texto, imagens), imagens, cwd: projeto?.cwd });
    });
    servidor.post<Tarefa>('/api/equipe/tarefas/:id/mensagens', (req) => {
      const imagens = lerImagens(req.body?.imagens);
      return equipe.continuar(req.params.id, lerTexto(req.body?.texto, imagens), imagens);
    });
    servidor.post<Tarefa>('/api/equipe/tarefas/:id/resposta', (req) => {
      const r = req.body as unknown as RespostaPendencia | null;
      if (!r || !['permitir', 'sempre', 'negar'].includes(r.decisao)) throw new ErroEquipe(400, 'Resposta inválida.');
      return equipe.responder(req.params.id, r);
    });
    servidor.post<Tarefa>('/api/equipe/tarefas/:id/parar', async (req) => {
      await equipe.parar(req.params.id);
      return { ok: true };
    });
    servidor.post<Tarefa>('/api/equipe/tarefas/:id/vista', (req) => {
      equipe.vista(req.params.id);
      return { ok: true };
    });
  }

  servidor.get('/api/busca', (req) => indice.buscar(texto((req.query as Record<string, unknown>).q) ?? ''));

  servidor.get('/api/eventos', (req, res) => {
    res.hijack();
    res.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.raw.write('retry: 3000\n\n');
    const enviar = (d: string) => res.raw.write(d);
    ouvintes.add(enviar);
    const pulso = setInterval(() => enviar(': ok\n\n'), 25_000);
    req.raw.on('close', () => {
      clearInterval(pulso);
      ouvintes.delete(enviar);
    });
  });

  if (opcoes.estaticos && existsSync(opcoes.estaticos)) servidor.register(fastifyStatic, { root: opcoes.estaticos });

  return {
    servidor,
    avisar: (evento = 'mudou') => {
      for (const o of ouvintes) o(`event: ${evento}\ndata: {}\n\n`);
    },
  };
}

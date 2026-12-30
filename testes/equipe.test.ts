import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Options, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it, vi } from 'vitest';
import { type App, comandosPossiveis, criarApp } from '../server/app.ts';
import { Equipe, type Executar } from '../server/equipe.ts';
import { criarCasa, criarIndice, ID1 } from './apoio.ts';

const fala = (text: string) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const fim = { type: 'result', subtype: 'success', is_error: false, result: 'ok' };

/** Claude falso: responde a cada mensagem com o que `roteiro` devolver. */
function falso(roteiro: (m: SDKUserMessage, o: Options) => Promise<unknown[]> | unknown[], disponiveis: { name: string; aliases?: string[] }[] = ['x', 'melhorar:melhorar', 'explicar', 'resumir'].map((name) => ({ name }))) {
  const chamadas: Options[] = [];
  const recebidas: SDKUserMessage[] = [];
  const executar = (({ prompt, options }: Parameters<Executar>[0]) => {
    chamadas.push(options);
    async function* g() {
      for await (const m of prompt) {
        recebidas.push(m);
        for (const r of await roteiro(m, options)) yield r;
      }
    }
    return Object.assign(g(), { interrupt: async () => {}, supportedCommands: async () => disponiveis });
  }) as unknown as Executar;
  return { executar, chamadas, recebidas };
}

function criar(executar: Executar, extra: { arquivo?: string } = {}) {
  const pasta = mkdtempSync(path.join(tmpdir(), 'ai-office-eq-'));
  const arquivo = extra.arquivo ?? path.join(pasta, 'equipe.json');
  const equipe = new Equipe({ arquivo, pasta: path.join(pasta, 'trabalho'), vault: 'C:\\vault', executar, avisar: () => {}, historico: () => [{ seq: 9, papel: 'voce', texto: 'antiga', quando: null }] });
  return { equipe, arquivo };
}
const estado = (e: Equipe, id: string, s: string) => vi.waitFor(() => expect(e.tarefa(id)?.estado).toBe(s));

describe('equipe', () => {
  it('chama a skill, guarda a resposta e continua na mesma sessão', async () => {
    const f = falso((m) => [fala(`resposta a ${m.message.content}`), fim]);
    const { equipe } = criar(f.executar);
    const t = equipe.pedir({ funcionario: 'id', comandos: ['melhorar:melhorar'], texto: 'oi joao', imagens: [] });
    await estado(equipe, t.id, 'pronta');
    expect(equipe.tarefa(t.id)?.mensagens.map((m) => m.texto)).toEqual(['oi joao', 'resposta a /melhorar:melhorar oi joao']);
    expect(equipe.listar()[0]).toMatchObject({ estado: 'pronta', vista: false, titulo: 'oi joao' });
    equipe.continuar(t.id, 'mais curto', []);
    await vi.waitFor(() => expect(equipe.tarefa(t.id)?.mensagens).toHaveLength(4));
    expect(f.recebidas[1]?.message.content).toBe('mais curto');
    expect(f.chamadas).toHaveLength(1);
  });

  it('acha a skill da conta onde a sincronização a colocou e não improvisa se ela sumiu', async () => {
    const comandos = comandosPossiveis('salvar', true);
    for (const [ha, esperado] of [
      [[{ name: 'salvar' }, { name: 'anthropic-skills:salvar' }], '/anthropic-skills:salvar oi'],
      [[{ name: 'salvar', aliases: ['anthropic-skills:salvar'] }], '/anthropic-skills:salvar oi'],
      [[{ name: 'salvar:salvar' }], '/salvar:salvar oi'],
    ] as const) {
      const f = falso(() => [fim], [...ha] as { name: string }[]);
      criar(f.executar).equipe.pedir({ funcionario: 'id', comandos, texto: 'oi', imagens: [] });
      await vi.waitFor(() => expect(f.recebidas[0]?.message.content).toBe(esperado));
    }
    const f = falso(() => [fim], []);
    const { equipe } = criar(f.executar);
    const t = equipe.pedir({ funcionario: 'id', comandos, texto: 'oi', imagens: [] });
    await estado(equipe, t.id, 'erro');
    expect(equipe.tarefa(t.id)?.erro).toContain('não encontrou a skill salvar');
    expect(f.recebidas).toHaveLength(0);
  });

  it('nunca pula permissões', async () => {
    const f = falso(() => [fim]);
    const { equipe } = criar(f.executar);
    equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: 'a', imagens: [] });
    await vi.waitFor(() => expect(f.chamadas).toHaveLength(1));
    expect(f.chamadas[0]).toMatchObject({ permissionMode: 'default', additionalDirectories: ['C:\\vault'] });
    expect(f.chamadas[0]?.allowedTools).toBeUndefined();
    expect(f.chamadas[0]?.allowDangerouslySkipPermissions).toBeUndefined();
  });

  it('manda imagem antes do comando', async () => {
    const f = falso(() => [fim]);
    const { equipe } = criar(f.executar);
    equipe.pedir({ funcionario: 'id', comandos: ['explicar'], texto: '', imagens: [{ tipo: 'image/png', dados: 'AAAA' }] });
    await vi.waitFor(() => expect(f.recebidas).toHaveLength(1));
    expect(f.recebidas[0]?.message.content).toMatchObject([{ type: 'image' }, { type: 'text', text: '/explicar' }]);
  });

  it('espera a decisão do usuário e limita o "sempre" à sessão', async () => {
    const respostas: unknown[] = [];
    const f = falso(async (_m, o) => {
      const pedir = () => o.canUseTool!('Write', { file_path: 'a.md', content: 'texto' }, {
        signal: new AbortController().signal, toolUseID: '1', requestId: '1',
        suggestions: [
          { type: 'addRules', rules: [{ toolName: 'Write', ruleContent: 'a.md' }], behavior: 'allow', destination: 'userSettings' },
          { type: 'setMode', mode: 'bypassPermissions', destination: 'session' },
        ],
      });
      respostas.push(await pedir());
      return [fim];
    });
    const { equipe } = criar(f.executar);
    const t = equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: 'grave', imagens: [] });
    await estado(equipe, t.id, 'esperando');
    const p = equipe.tarefa(t.id)!.pendencias[0]!;
    expect(p).toMatchObject({ ferramenta: 'Write', campos: [{ nome: 'file_path', valor: 'a.md' }, { nome: 'content', valor: 'texto' }], regras: ['Write: a.md'] });
    expect(() => equipe.continuar(t.id, 'x', [])).toThrow('Espere');
    equipe.responder(t.id, { pendencia: p.id, decisao: 'sempre' });
    await estado(equipe, t.id, 'pronta');
    expect(respostas[0]).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'addRules', destination: 'session' }] });
    expect((respostas[0] as { updatedPermissions: unknown[] }).updatedPermissions).toHaveLength(1);
    expect(() => equipe.responder(t.id, { pendencia: p.id, decisao: 'permitir' })).toThrow('já foi respondida');
  });

  it('parar nega o que está pendente', async () => {
    let resposta: unknown;
    const f = falso(async (_m, o) => {
      resposta = await o.canUseTool!('Bash', { command: 'x' }, { signal: new AbortController().signal, toolUseID: '1', requestId: '1' });
      return [fim];
    });
    const { equipe } = criar(f.executar);
    const t = equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: 'a', imagens: [] });
    await estado(equipe, t.id, 'esperando');
    await equipe.parar(t.id);
    await vi.waitFor(() => expect(resposta).toMatchObject({ behavior: 'deny' }));
    expect(equipe.tarefa(t.id)).toMatchObject({ estado: 'parada', pendencias: [] });
  });

  it('mostra a falha e limita quantos trabalham juntos', async () => {
    const quebra = criar((() => { throw new Error('claude não encontrado'); }) as unknown as Executar).equipe;
    const t = quebra.pedir({ funcionario: 'id', comandos: ['x'], texto: 'a', imagens: [] });
    await estado(quebra, t.id, 'erro');
    expect(quebra.tarefa(t.id)?.erro).toBe('claude não encontrado');
    const { equipe } = criar(falso(() => new Promise(() => {})).executar);
    for (let i = 0; i < 4; i++) equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: `${i}`, imagens: [] });
    expect(() => equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: '5', imagens: [] })).toThrow('Já há 4');
  });

  it('depois de reiniciar, retoma pelo id e tolera lista estragada', async () => {
    const f = falso(() => [fala('oi'), fim]);
    const { equipe, arquivo } = criar(f.executar);
    const t = equipe.pedir({ funcionario: 'id', comandos: ['x'], texto: 'a', imagens: [] });
    await estado(equipe, t.id, 'pronta');
    const outra = criar(f.executar, { arquivo }).equipe;
    expect(outra.tarefa(t.id)?.mensagens[0]?.texto).toBe('antiga');
    outra.continuar(t.id, 'de novo', []);
    await vi.waitFor(() => expect(f.chamadas.at(-1)).toMatchObject({ resume: t.id }));
    writeFileSync(arquivo, '{ruim');
    expect(criar(f.executar, { arquivo }).equipe.listar()).toEqual([]);
  });
});

describe('api da equipe', () => {
  async function subir(): Promise<{ app: App; f: ReturnType<typeof falso>; doc: string }> {
    const { claude, vault } = criarCasa();
    const indice = criarIndice(claude, vault);
    await indice.atualizar();
    const f = falso(() => [fala('feito'), fim]);
    const app = criarApp(indice, { porta: 4317, equipe: criar(f.executar).equipe });
    return { app, f, doc: indice.escritorio().documentos.find((d) => d.titulo === 'resumir')!.id };
  }
  const base = { host: '127.0.0.1:4317' };
  const proprio = { ...base, origin: 'http://127.0.0.1:4317' };

  it('aceita pedido só do próprio site e só para skills suas', async () => {
    const { app, f, doc } = await subir();
    const pedir = (headers: Record<string, string>, payload: object, url = '/api/equipe/tarefas') => app.servidor.inject({ method: 'POST', url, headers, payload });
    const bom = { funcionario: doc, texto: 'este texto' };
    expect((await pedir(base, bom)).statusCode).toBe(403);
    expect((await pedir({ ...base, origin: 'https://mal.exemplo' }, bom)).statusCode).toBe(403);
    expect((await pedir({ ...proprio, 'sec-fetch-site': 'cross-site' }, bom)).statusCode).toBe(403);
    expect((await pedir(proprio, bom, '/api/escritorio')).statusCode).toBe(405);
    expect((await app.servidor.inject({ method: 'POST', url: '/api/equipe/tarefas', headers: { ...proprio, 'content-type': 'text/plain' }, payload: JSON.stringify(bom) })).statusCode).toBe(415);
    expect((await pedir(proprio, { funcionario: ID1, texto: 'x' })).statusCode).toBe(404);
    expect((await pedir(proprio, { funcionario: doc, texto: '  ' })).statusCode).toBe(400);
    expect((await pedir(proprio, { funcionario: doc, texto: 'x', projeto: 'inventado' })).statusCode).toBe(400);
    expect((await pedir(proprio, { funcionario: doc, imagens: [{ tipo: 'text/html', dados: 'AAAA' }] })).statusCode).toBe(400);
    expect(f.chamadas).toHaveLength(0);
    const r = await pedir(proprio, bom);
    expect(r.statusCode).toBe(200);
    await vi.waitFor(() => expect(f.recebidas[0]?.message.content).toBe('/resumir este texto'));
    await app.servidor.close();
  });
});

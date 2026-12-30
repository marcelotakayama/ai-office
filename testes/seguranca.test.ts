import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Acesso } from '../server/acesso.ts';
import { type App, criarApp } from '../server/app.ts';
import { mascarar } from '../server/mascarar.ts';
import { limparEntrada } from '../server/leitores/transcricao.ts';
import { criarCasa, criarIndice, ID1 } from './apoio.ts';

describe('acesso', () => {
  it('recusa caminhos de fora e credenciais', async () => {
    const { claude, vault, escrever } = criarCasa();
    const a = new Acesso();
    a.permitir(path.join(vault, 'Dev'));
    await expect(a.texto(path.join(vault, 'Dev/../Diario/2026-12-20.md'))).rejects.toThrow('fora das pastas');
    await expect(a.texto(path.join(claude, 'CLAUDE.md'))).rejects.toThrow('fora das pastas');
    a.permitir(claude);
    await expect(a.texto(path.join(claude, '.credentials.json'))).rejects.toThrow('credencial');
    await expect(a.texto(escrever('.claude/sessions/1.abc.key', 'x'))).rejects.toThrow('credencial');
  });
});

describe('mascarar', () => {
  it.each([
    ['chave sk-ant-api03-abcdefghijklmnop1234', 'abcdefghijklmnop'],
    ['ghp_abcdefghijklmnopqrstuvwxyz012345', 'ghp_'],
    ['postgres://app:s3nh4f0rte@db:5432/x', 's3nh4f0rte'],
    ['Authorization: Bearer abcdef0123456789abcdef', 'abcdef0123456789'],
    ['"api_key": "a1b2c3d4e5f6"', 'a1b2c3d4e5f6'],
    ['SENHA=minhasenha123', 'minhasenha123'],
  ])('esconde %s', (texto, segredo) => expect(mascarar(texto)).not.toContain(segredo));

  it('não mexe em texto comum', () => {
    for (const t of ['const token = lerToken(req)', 'a senha: use uma forte', 'http://127.0.0.1:4317/api', 'task-force-de-skill-novo']) {
      expect(mascarar(t)).toBe(t);
    }
  });
});

it('limpa as marcações do texto do usuário', () => {
  expect(limparEntrada('<system-reminder>x</system-reminder>\nOi <pasted_content id="1">colado</pasted_content>')).toBe('Oi colado');
  expect(limparEntrada('<command-message>m</command-message>\n<command-name>/mcp</command-name><command-args>a b</command-args>')).toBe('/mcp a b');
  expect(limparEntrada('<wake reason="mention"><message trigger="true" from="human">crie &quot;isto&quot;</message><message from="agent">x</message></wake>')).toBe('crie "isto"');
  expect(limparEntrada('<task-notification>x</task-notification>')).toBe('');
});

describe('api', () => {
  let app: App;
  const pedir = (url: string, headers: Record<string, string> = {}, method: 'GET' | 'POST' = 'GET') =>
    app.servidor.inject({ method, url, headers: { host: '127.0.0.1:4317', ...headers } });
  beforeAll(async () => {
    const { claude, vault } = criarCasa();
    const indice = criarIndice(claude, vault);
    await indice.atualizar();
    app = criarApp(indice, { porta: 4317 });
  });
  afterAll(() => app.servidor.close());

  it('responde ao próprio site', async () => {
    expect((await pedir('/api/escritorio')).statusCode).toBe(200);
    expect((await pedir(`/api/conversas/${ID1}/mensagens?limite=1`)).json()).toHaveLength(1);
    expect((await pedir('/api/busca?q=banco')).json()[0].ref).toBe(ID1);
    expect((await pedir('/api/conversas/nada')).statusCode).toBe(404);
  });

  it('recusa outros sites, outros hosts e escrita', async () => {
    expect((await pedir('/api/escritorio', { host: 'mal.exemplo:4317' })).statusCode).toBe(403);
    expect((await pedir('/api/escritorio', { origin: 'https://mal.exemplo' })).statusCode).toBe(403);
    expect((await pedir('/api/escritorio', { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await pedir('/api/escritorio', {}, 'POST')).statusCode).toBe(405);
  });

  it('não aceita caminho de arquivo como documento', async () => {
    expect((await pedir('/api/documentos/..%2F.credentials.json')).statusCode).toBe(404);
  });
});

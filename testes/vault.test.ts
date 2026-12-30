import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { criarApp } from '../server/app.ts';
import { resumir } from '../server/leitores/documentos.ts';
import { extrairLinks, Resolvedor } from '../server/vault.ts';
import { criarCasa, criarIndice } from './apoio.ts';

it('extrai links com apelido, seção, tabela e imagem, fora de código', () => {
  expect(extrairLinks('[[A]] [[Pasta/B#Seção|b]] | [[C\\|c]] | ![[foto.png|200]] `[[não]]`\n```\n[[não]]\n```\n[[A]]')).toEqual(['A', 'Pasta/B', 'C', 'foto.png']);
});

it('resolve como o Obsidian: caminho exato, final do caminho, nome mais curto', () => {
  const r = new Resolvedor([{ rel: 'Q/Mat/Matemática.md', id: '1' }, { rel: 'P/Matemática.md', id: '2' }, { rel: 'Dev/loja/_index.md', id: '3' }]);
  expect(r.achar('Q/Mat/Matemática')).toBe('1');
  expect(r.achar('matema\u0301tica')).toBe('2');
  expect(r.achar('loja/_index')).toBe('3');
  expect(r.achar('nada')).toBeNull();
});

it('resume a nota sem marcação', () => {
  expect(resumir('# T\n\n> [!info] Tema\n> Matemática → **Conjuntos** de [[Q/X|xis]]')).toBe('Matemática → Conjuntos de xis');
});

describe('vault', () => {
  it('serve notas ligadas e imagens, sem ler pastas ocultas', async () => {
    const { claude, vault, escrever } = criarCasa();
    escrever('vault/Receitas/Bolo.md', '---\ntags: [doce]\npasta: "[[Receitas]]"\n---\n# Bolo\n\nVer [[loja/_index|a loja]] e ![[bolo.png]] e [[sumiu]]');
    escrever('vault/Receitas/Receitas.md', '# Receitas');
    escrever('vault/Receitas/img/bolo.png', 'PNG');
    escrever('vault/.obsidian/segredo.md', 'token');
    escrever('vault/.obsidian/x.png', 'PNG');
    const indice = criarIndice(claude, vault);
    await indice.atualizar();
    const notas = indice.escritorio().documentos.filter((d) => d.tipo === 'nota');
    expect(notas.map((n) => `${n.grupo}|${n.pasta}|${n.titulo}`).sort()).toEqual([
      'Dev|Dev/loja|Visão geral de loja', 'Diario|Diario|2026-12-20', 'Receitas|Receitas|Bolo', 'Receitas|Receitas|Receitas',
    ]);
    const id = (t: string) => notas.find((n) => n.titulo === t)!.id;
    const bolo = indice.nota(id('Bolo'))!;
    expect(bolo.propriedades).toEqual({ tags: ['doce'], pasta: '[[Receitas]]' });
    expect(bolo.links).toEqual({ 'loja/_index': id('Visão geral de loja'), Receitas: id('Receitas') });
    expect(indice.nota(id('Receitas'))!.citadaPor).toEqual([{ id: id('Bolo'), titulo: 'Bolo', pasta: 'Receitas' }]);
    await expect(indice.acesso.texto(path.join(vault, '.obsidian/segredo.md'))).rejects.toThrow('fora das pastas');

    const { servidor } = criarApp(indice, { porta: 4317 });
    const r = await servidor.inject({ url: `/api/anexos/${bolo.imagens['bolo.png']}`, headers: { host: '127.0.0.1:4317' } });
    expect([r.statusCode, r.headers['content-type'], r.body]).toEqual([200, 'image/png', 'PNG']);
    expect((await servidor.inject({ url: '/api/anexos/nada', headers: { host: '127.0.0.1:4317' } })).statusCode).toBe(404);
    await servidor.close();
  });
});

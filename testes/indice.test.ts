import { appendFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { consultaFts } from '../server/indice.ts';
import { lerSessoesAbertas } from '../server/leitores/vivas.ts';
import { Acesso } from '../server/acesso.ts';
import { criarCasa, criarIndice, fala, ID1, ID2, linha } from './apoio.ts';

async function pronto() {
  const casa = criarCasa();
  const indice = criarIndice(casa.claude, casa.vault);
  await indice.atualizar();
  return { ...casa, indice, arquivo: path.join(casa.claude, 'projects/C--codigo-loja', `${ID1}.jsonl`) };
}

describe('índice', () => {
  it('separa conversas suas, automáticas e subagentes', async () => {
    const { indice } = await pronto();
    const e = indice.escritorio();
    expect(e.totais).toEqual({ conversas: 1, automaticas: 1, subagentes: 1 });
    expect(e.projetos.map((p) => p.nome)).toEqual(['loja']);
    expect(e.meses).toEqual([{ mes: '2026-12', conversas: 1 }]);
    expect(indice.conversa(ID1)).toMatchObject({ titulo: 'Migração do banco', mensagens: 2, subagentes: 1, automatica: false });
    expect(indice.conversa(ID2)).toMatchObject({ titulo: 'Tarefa de auditoria', automatica: true });
    expect(indice.conversas({ pai: ID1, limite: 10, pular: 0 }).total).toBe(1);
  });

  it('lê documentos, ignora a lixeira e tolera YAML inválido', async () => {
    const { indice } = await pronto();
    const docs = indice.escritorio().documentos;
    const de = (t: string) => docs.filter((d) => d.tipo === t).map((d) => d.titulo).sort();
    expect(de('habilidade')).toEqual(['publicar', 'quebrada', 'resumir']);
    expect(docs.find((d) => d.titulo === 'quebrada')?.descricao).toBe('Use quando: pedirem: algo');
    expect(de('memoria')).toEqual(['CLAUDE.md global', 'preferencias']);
    expect(docs.find((d) => d.titulo === 'preferencias')?.grupo).toBe('Memórias: loja');
    expect(docs.find((d) => d.tipo === 'plano')).toMatchObject({ titulo: 'Loja nova', conversa: ID1 });
  });

  it('segue atalho de skill instalada, mas não para fora das pastas permitidas', async () => {
    const { claude, vault, escrever } = criarCasa();
    escrever('.agents/skills/achar/SKILL.md', '---\nname: achar\n---\n');
    escrever('fora/espia/SKILL.md', '---\nname: espia\n---\n');
    const raiz = path.dirname(claude);
    symlinkSync(path.join(raiz, '.agents/skills/achar'), path.join(claude, 'skills/achar'), 'junction');
    symlinkSync(path.join(raiz, 'fora/espia'), path.join(claude, 'skills/espia'), 'junction');
    const indice = criarIndice(claude, vault);
    await indice.atualizar();
    const nomes = indice.escritorio().documentos.map((d) => d.titulo);
    expect(nomes).toContain('achar');
    expect(nomes).not.toContain('espia');
  });

  it('skill sua da conta tem o mesmo id como skill ou como plugin', async () => {
    const ids: string[] = [];
    for (const plugin of [false, true]) {
      const { claude, escrever } = criarCasa();
      const skill = '---\nname: minha\n---\n';
      if (plugin) {
        escrever('.claude/plugins/synced/c1/minha~g2/skills/minha/SKILL.md', skill);
        escrever('.claude/plugins/synced/c1/minha~g2.meta.json', '{"marketplace_kind":"account_uploads"}');
      } else {
        escrever('.claude/skills/synced/c1/minha/SKILL.md', skill);
        escrever('.claude/skills/synced/c1/pdf/SKILL.md', '---\nname: pdf\n---\n');
        escrever('.claude/skills/synced/c1/manifest.json', '{"skills":[{"name":"minha","isOwn":true},{"name":"pdf"}]}');
      }
      const indice = criarIndice(claude);
      await indice.atualizar();
      const docs = indice.escritorio().documentos;
      expect(docs.find((d) => d.titulo === 'minha')?.grupo).toBe('Skills da sua conta');
      if (!plugin) expect(docs.find((d) => d.titulo === 'pdf')?.grupo).toBe('Skills do Claude');
      ids.push(docs.find((d) => d.titulo === 'minha')!.id);
    }
    expect(ids[0]).toBe(ids[1]);
  });

  it('conversa na pasta pessoal não transforma as skills globais em skills de projeto', async () => {
    const { indice, claude, escrever } = await pronto();
    escrever(`.claude/projects/C--casa/${ID2}.jsonl`, fala('user', 'oi', { cwd: path.dirname(claude) }));
    await indice.atualizar();
    expect(indice.escritorio().documentos.find((d) => d.titulo === 'resumir')?.grupo).toBe('Suas skills');
  });

  it('lê só o que foi acrescentado e espera a linha terminar', async () => {
    const { indice, arquivo } = await pronto();
    expect(await indice.atualizar()).toBe(false);
    const nova = fala('user', 'E o rollback?');
    appendFileSync(arquivo, nova.slice(0, 40));
    await indice.atualizar();
    expect(indice.conversa(ID1)?.mensagens).toBe(2);
    appendFileSync(arquivo, nova.slice(40));
    expect(await indice.atualizar()).toBe(true);
    expect(indice.mensagens(ID1, { depois: 0, limite: 10 }).map((m) => m.texto)).toEqual([
      'Como faço a migração do banco?', 'Primeiro crie uma decisão registrada.', 'E o rollback?',
    ]);
  });

  it('refaz a conversa reescrita e remove a apagada', async () => {
    const { indice, arquivo, escrever } = await pronto();
    escrever(`.claude/projects/C--codigo-loja/${ID1}.jsonl`, fala('user', 'Outra'));
    await indice.atualizar();
    expect(indice.mensagens(ID1, { depois: 0, limite: 10 }).map((m) => m.texto)).toEqual(['Outra']);
    expect(indice.buscar('rollback migração')).toEqual([]);
    rmSync(arquivo);
    await indice.atualizar();
    expect(indice.conversa(ID1)).toBeNull();
  });

  it('título dado pelo usuário vence o automático', async () => {
    const { indice, arquivo } = await pronto();
    appendFileSync(arquivo, linha({ type: 'custom-title', customTitle: 'Meu nome' }) + linha({ type: 'ai-title', aiTitle: 'Outro' }));
    await indice.atualizar();
    expect(indice.conversa(ID1)?.titulo).toBe('Meu nome');
  });

  it('busca sem acento, por prefixo, em tudo', async () => {
    const { indice } = await pronto();
    expect(indice.buscar('decisao')[0]).toMatchObject({ tipo: 'conversa', ref: ID1, trecho: expect.stringContaining('\u0001decisão\u0002') });
    expect(indice.buscar('resum')[0]).toMatchObject({ tipo: 'habilidade', titulo: 'resumir' });
    expect(indice.buscar('"* OR (')).toEqual([]);
    expect(consultaFts('a" OR b*')).toBe('"a"* "OR"* "b"*');
  });

  it('pagina mensagens a partir do fim', async () => {
    const { indice } = await pronto();
    const [ultima] = indice.mensagens(ID1, { limite: 1 });
    expect(ultima?.papel).toBe('claude');
    expect(indice.mensagens(ID1, { antes: ultima!.seq, limite: 5 }).map((m) => m.papel)).toEqual(['voce']);
  });

  it('não altera os arquivos lidos', async () => {
    const { indice, arquivo } = await pronto();
    const antes = readFileSync(arquivo);
    await indice.atualizar();
    expect(readFileSync(arquivo).equals(antes)).toBe(true);
  });
});

describe('sessões abertas', () => {
  it('mostra só processos vivos e tolera arquivo pela metade', async () => {
    const { claude, escrever } = criarCasa();
    escrever('.claude/sessions/10.json', JSON.stringify({ pid: 10, sessionId: ID1, name: 'A', cwd: 'C:\\x', status: 'busy' }));
    escrever('.claude/sessions/11.json', JSON.stringify({ pid: 11, sessionId: ID2, status: 'idle' }));
    escrever('.claude/sessions/12.json', '{"pid":');
    escrever('.claude/sessions/10.abc.key', 'chave');
    const acesso = new Acesso();
    acesso.permitir(path.join(claude, 'sessions'));
    expect(await lerSessoesAbertas(acesso, claude, (pid) => pid === 10)).toEqual([{ id: ID1, nome: 'A', cwd: 'C:\\x', ocupada: true }]);
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Documento, Escritorio, ResumoTarefa } from '../compartilhado/tipos.ts';
import { funcionarios, montarPlanta, nomeFuncionario, objetoDaRota } from '../web/src/mapa/planta.ts';
import { rotas } from '../web/src/rotas.ts';
import { Texto } from '../web/src/texto.tsx';
import { montarArvore, paraMarkdown } from '../web/src/vault.ts';

const nota = { links: { 'Q/Crase': 'n1' }, imagens: { 'foto.png': 'i1' } };
const html = (corpo: string) => renderToStaticMarkup(createElement(Texto, null, paraMarkdown(corpo, nota)));

describe('leitura do Obsidian', () => {
  it('liga notas, marca as que não existem e mostra imagens', () => {
    expect(html('[[Q/Crase|a crase]]')).toContain('<a href="#/nota/n1">a crase</a>');
    expect(html('[[Q/Crase#Regra]]')).toContain('>Crase</a>');
    expect(html('[[sumiu]]')).toContain('class="sem-nota"');
    expect(html('![[foto.png|200]]')).toMatch(/<img src="\/api\/anexos\/i1"[^>]*width:200px/);
    expect(html('![[outra.png]]')).toContain('imagem não encontrada');
    expect(html('| a |\n|---|\n| [[Q/Crase\\|x]] |')).toContain('<td><a href="#/nota/n1">x</a></td>');
  });

  it('esconde comentários, destaca e respeita código', () => {
    expect(html('a %%segredo%% ==b==')).toBe('<div class="md"><p>a  <mark>b</mark></p></div>');
    expect(html('`[[Q/Crase]]`')).toContain('<code>[[Q/Crase]]</code>');
  });

  it('gabarito recolhido começa fechado', () => {
    const h = html('> [!success]- Gabarito\n> **Letra A.** Porque sim\n> - B) não');
    expect(h).toMatch(/<details class="destaque d-success">\s*<summary class="destaque-titulo">Gabarito<\/summary>/);
    expect(h).toContain('<strong>Letra A.</strong> Porque sim');
    expect(h).toContain('<li>B) não</li>');
    expect(html('> [!info]\n> texto')).toMatch(/<div class="destaque d-info">\s*<p class="destaque-titulo">Info<\/p>/);
    expect(html('> citação comum')).toContain('<blockquote>');
  });

  it('mantém quebras de linha simples nas notas', () => {
    const h = renderToStaticMarkup(createElement(Texto, { quebras: true, children: '**a**\nb' }));
    expect(h).toMatch(/<strong>a<\/strong><br\/>\s*b/);
  });

  it('não carrega imagem de fora nem aceita HTML', () => {
    expect(html('![x](https://mal.exemplo/p.png) <script>1</script>')).not.toMatch(/<img|<script/);
  });

  it('monta a árvore com totais', () => {
    expect(montarArvore(['', 'Q', 'Q/Mat', 'Q/Mat', 'Dev'])).toMatchObject([
      { nome: 'Dev', total: 1 }, { nome: 'Q', total: 3, pastas: [{ caminho: 'Q/Mat', total: 2 }] },
    ]);
  });
});

describe('equipe no mapa', () => {
  const skill = (titulo: string, grupo: string): Documento => ({
    id: titulo, tipo: 'habilidade', titulo, descricao: '', grupo, invocacao: `/${titulo}`, caminho: '', alterado: '', conversa: null, pasta: null,
  });
  const e = {
    projetos: [], meses: [], vivas: [], totais: { conversas: 0, automaticas: 0, subagentes: 0 }, indexando: false, vaultDisponivel: true,
    documentos: [skill('founder-cfo', 'Suas skills'), skill('explicador-de-questoes', 'Skills da sua conta'), skill('pdf', 'Skills do Claude'), skill('salvar-tudo-e-desligar', 'Suas skills')],
  } as Escritorio;
  const tarefa = (estado: ResumoTarefa['estado'], id: string): ResumoTarefa => ({
    id, funcionario: 'founder-cfo', titulo: id, cwd: '', criada: '', atualizada: '', estado, vista: estado !== 'pronta', pendencias: 0,
  });

  it('só as suas skills viram funcionários', () => {
    expect(funcionarios(e).map((f) => nomeFuncionario(f.titulo))).toEqual(['Explicador de questões', 'Founder CFO']);
  });

  it('o balão mostra o que é mais urgente e a mesa abre esse pedido', () => {
    const p = montarPlanta(e, [tarefa('pronta', 'a'), tarefa('esperando', 'b'), tarefa('trabalhando', 'c')]);
    const cfo = p.pessoas.find((x) => x.id === 'f:founder-cfo')!;
    expect(cfo).toMatchObject({ balao: { texto: 'precisa de você' }, rota: rotas.funcionario('founder-cfo', 'b') });
    expect(p.pessoas.find((x) => x.id === 'f:explicador-de-questoes')!.balao).toBeNull();
    expect(objetoDaRota(p, e, rotas.funcionario('founder-cfo', 'c'))?.id).toBe('funcionario:founder-cfo');
  });
});

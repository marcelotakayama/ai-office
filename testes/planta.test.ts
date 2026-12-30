import { describe, expect, it } from 'vitest';
import type { Documento, Escritorio } from '../compartilhado/tipos.ts';
import { caminho, ehPiso, montarPlanta, objetoDaRota } from '../web/src/mapa/planta.ts';
import { lerRota, rotas } from '../web/src/rotas.ts';

function dados(n: number): Escritorio {
  const doc = (tipo: Documento['tipo'], i: number): Documento => ({
    id: `${tipo}${i}`, tipo, titulo: `${tipo} ${i}`, descricao: '', grupo: tipo === 'plano' ? 'Planos' : `Grupo ${i}`,
    invocacao: null, caminho: '', alterado: '2026-12-01', conversa: null, pasta: null,
  });
  const lista = Array.from({ length: n }, (_, i) => i);
  return {
    projetos: lista.map((i) => ({ id: `p${i}`, nome: `P${i}`, cwd: '', conversas: 1, ultima: null })),
    documentos: lista.flatMap((i) => [doc('habilidade', i), doc('memoria', i), doc('plano', i), doc('nota', i), { ...doc('habilidade', i + 100), grupo: 'Suas skills', invocacao: `/s${i}` }]),
    meses: lista.map((i) => ({ mes: `2026-${String((i % 12) + 1).padStart(2, '0')}`, conversas: 1 })),
    vivas: lista.map((i) => ({ id: `v${i}`, nome: `V${i}`, cwd: '', projeto: `p${i % 2}`, ocupada: true })),
    totais: { conversas: n, automaticas: n, subagentes: 0 },
    indexando: false,
    vaultDisponivel: true,
  };
}

describe.each([0, 1, 5, 40])('planta com %i de cada', (n) => {
  const e = dados(n);
  const p = montarPlanta(e);

  it('põe tudo sobre o piso, sem sobrepor', () => {
    const usados = new Set<string>();
    for (const o of p.objetos) {
      for (let y = o.y; y < o.y + o.a; y++) for (let x = o.x; x < o.x + o.l; x++) {
        expect(ehPiso(x, y), `${o.id} em ${x},${y}`).toBe(true);
        expect(usados.has(`${x},${y}`), `${o.id} sobrepõe em ${x},${y}`).toBe(false);
        usados.add(`${x},${y}`);
      }
    }
  });

  it('deixa chegar a todos os móveis', () => {
    for (const o of p.objetos.filter((o) => o.rota)) {
      expect(o.acesso.some((a) => caminho(p.bloqueado, p.inicio, a)), o.id).toBe(true);
    }
  });

  it('acha um móvel para cada documento e projeto', () => {
    for (const d of e.documentos) expect(objetoDaRota(p, e, d.tipo === 'nota' ? rotas.nota(d.id) : rotas.doc(d.id)), d.id).not.toBeNull();
    for (const x of e.projetos.slice(0, 5)) expect(objetoDaRota(p, e, rotas.projeto(x.id))).not.toBeNull();
  });
});

it('interpreta rotas', () => {
  expect(lerRota(rotas.conversa('a:b'))).toMatchObject({ tela: 'conversa', id: 'a:b' });
  expect(lerRota(rotas.sala('biblioteca', { grupo: 'Suas skills' })).filtros.get('grupo')).toBe('Suas skills');
  expect(lerRota('#/nada').tela).toBeNull();
  expect(lerRota('#/doc/%E0%A4%A').id).toBe('');
});

// Monta a planta do escritório a partir dos dados. Sem Phaser, para poder ser testada.
import { ehFuncionario, GRUPOS_EQUIPE } from '../../../compartilhado/equipe.ts';
import type { Documento, Escritorio, EstadoTarefa, ResumoTarefa } from '../../../compartilhado/tipos.ts';
import { rotas, type Sala, SALAS } from '../rotas.ts';

export const LARGURA = 48;
export const ALTURA = 49;
export const TILE = 16;

export interface Ponto { x: number; y: number }
export interface Retangulo extends Ponto { l: number; a: number }

export type Arte = 'mesa' | 'estante' | 'gaveta' | 'plano' | 'quadro' | 'planta' | 'reuniao' | 'cafe' | 'sofa' | 'funcionario' | 'notas';

export interface Objeto extends Retangulo {
  id: string;
  sala: Sala | null;
  arte: Arte;
  rotulo: string;
  detalhe: string;
  /** Rota aberta ao interagir; null para decoração. */
  rota: string | null;
  /** De onde se interage. */
  acesso: Ponto[];
  ativo: boolean;
}

export interface Pessoa extends Ponto {
  id: string;
  nome: string;
  /** Móvel em que a pessoa atende. */
  movel: string;
  /** Aberta ao clicar na pessoa. */
  rota: string;
  /** Balão sobre a cabeça; null para quem está livre. */
  balao: { texto: string; tom: 'ativo' | 'atencao' | 'pronto' } | null;
  ocupada: boolean;
}

export interface Planta {
  objetos: Objeto[];
  pessoas: Pessoa[];
  /** true onde não se anda, por [y][x]. */
  bloqueado: boolean[][];
  inicio: Ponto;
}

export const COMODOS: Record<Sala, Retangulo> = {
  biblioteca: { x: 1, y: 3, l: 15, a: 9 },
  arquivo: { x: 17, y: 3, l: 15, a: 9 },
  planos: { x: 33, y: 3, l: 14, a: 9 },
  trabalho: { x: 1, y: 22, l: 31, a: 10 },
  memoria: { x: 33, y: 22, l: 14, a: 10 },
  equipe: { x: 1, y: 35, l: 31, a: 13 },
  obsidian: { x: 33, y: 35, l: 14, a: 13 },
};
const CORREDOR: Retangulo = { x: 1, y: 15, l: 46, a: 4 };
const PORTAS: Retangulo[] = [
  { x: 7, y: 12, l: 3, a: 3 }, { x: 23, y: 12, l: 3, a: 3 }, { x: 38, y: 12, l: 3, a: 3 },
  { x: 15, y: 19, l: 3, a: 3 }, { x: 38, y: 19, l: 3, a: 3 },
  { x: 16, y: 32, l: 2, a: 3 }, { x: 38, y: 32, l: 3, a: 3 },
];

const contem = (r: Retangulo, x: number, y: number) => x >= r.x && x < r.x + r.l && y >= r.y && y < r.y + r.a;

export function ehPiso(x: number, y: number): boolean {
  return [...Object.values(COMODOS), CORREDOR, ...PORTAS].some((r) => contem(r, x, y));
}

export function salaEm(x: number, y: number): Sala | null {
  return SALAS.find((s) => contem(COMODOS[s.id], x, y))?.id ?? null;
}

interface Item { id: string; rotulo: string; detalhe: string; rota: string; ativo?: boolean }

/** Distribui itens em vagas; o que não couber vira um último móvel que abre a sala toda. */
function distribuir(sala: Sala, arte: Arte, itens: Item[], vagas: Ponto[], l: number, a: number): Objeto[] {
  const cabem = itens.length <= vagas.length ? itens : itens.slice(0, vagas.length - 1);
  const todos: Item[] = cabem.length === itens.length
    ? cabem
    : [...cabem, { id: `${sala}:mais`, rotulo: `Mais ${itens.length - cabem.length}`, detalhe: 'ver todos', rota: rotas.sala(sala) }];
  return todos.map((i, n) => {
    const { x, y } = vagas[n]!;
    const acesso = Array.from({ length: l }, (_, k) => ({ x: x + k, y: y + a }));
    return { ...i, sala, arte, x, y, l, a, acesso, ativo: i.ativo ?? false };
  });
}

function grade(r: Retangulo, dx: number, dy: number, passoX: number, passoY: number, colunas: number, linhas: number): Ponto[] {
  return Array.from({ length: colunas * linhas }, (_, i) => ({
    x: r.x + dx + (i % colunas) * passoX,
    y: r.y + dy + Math.floor(i / colunas) * passoY,
  }));
}

export function idGrupo(tipo: string, grupo: string): string {
  return `${tipo}:${grupo}`;
}

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function nomeMes(mes: string): string {
  const [ano = '', m = ''] = mes.split('-');
  return `${NOMES_MES[Number(m) - 1] ?? m} ${ano}`;
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const PRIMEIROS = ['Suas skills', 'Seus comandos', 'Skills da sua conta', 'Skills do Claude', 'Plugins', 'Instruções'];

export function funcionarios(e: Escritorio): Documento[] {
  return e.documentos
    .filter(ehFuncionario)
    .sort((a, b) => GRUPOS_EQUIPE.indexOf(a.grupo) - GRUPOS_EQUIPE.indexOf(b.grupo) || a.titulo.localeCompare(b.titulo));
}

const ACENTOS: Record<string, string> = { questoes: 'questões', informacoes: 'informações', cfo: 'CFO', ops: 'operações' };
/** "explicador-de-questoes" vira "Explicador de questões". */
export function nomeFuncionario(titulo: string): string {
  const t = titulo.split(/[-_]/).map((p) => ACENTOS[p] ?? p).join(' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const BALOES: Partial<Record<EstadoTarefa, Pessoa['balao']>> = {
  esperando: { texto: 'precisa de você', tom: 'atencao' }, trabalhando: { texto: '● trabalhando', tom: 'ativo' },
  erro: { texto: 'algo falhou', tom: 'atencao' }, pronta: { texto: 'pronto!', tom: 'pronto' },
};

export function agrupar(e: Escritorio, tipo: 'habilidade' | 'memoria' | 'nota'): { grupo: string; total: number }[] {
  const conta = new Map<string, number>();
  for (const d of e.documentos) if (d.tipo === tipo) conta.set(d.grupo, (conta.get(d.grupo) ?? 0) + 1);
  const ordem = (g: string) => (PRIMEIROS.indexOf(g) + 1 || 99);
  return [...conta].map(([grupo, total]) => ({ grupo, total }))
    .sort((a, b) => ordem(a.grupo) - ordem(b.grupo) || a.grupo.localeCompare(b.grupo));
}

export function montarPlanta(e: Escritorio, equipe: ResumoTarefa[] = []): Planta {
  const C = COMODOS;
  const objetos: Objeto[] = [];

  const ocupados = new Set(e.vivas.map((v) => v.projeto));
  const mesas: Item[] = e.projetos.map((p) => ({
    id: `projeto:${p.id}`, rotulo: p.nome, detalhe: plural(p.conversas, 'conversa', 'conversas'), rota: rotas.projeto(p.id), ativo: ocupados.has(p.id),
  }));
  objetos.push(...distribuir('trabalho', 'mesa', mesas, grade(C.trabalho, 1, 2, 6, 4, 5, 2), 3, 1));

  const time = funcionarios(e);
  objetos.push(...distribuir('equipe', 'funcionario', time.map((d) => ({
    id: `funcionario:${d.id}`, rotulo: nomeFuncionario(d.titulo), detalhe: 'falar com o funcionário', rota: rotas.funcionario(d.id),
  })), grade(C.equipe, 1, 1, 4, 3, 7, 4), 2, 1));
  objetos.push(...distribuir('obsidian', 'notas', agrupar(e, 'nota').map((g) => ({
    id: idGrupo('nota', g.grupo), rotulo: g.grupo, detalhe: plural(g.total, 'nota', 'notas'),
    rota: rotas.sala('obsidian', g.grupo === 'Raiz do vault' ? { raiz: '1' } : { pasta: g.grupo }),
  })), grade(C.obsidian, 1, 0, 3, 4, 4, 3), 2, 2));

  const estantes = (tipo: 'habilidade' | 'memoria', sala: Sala): Item[] =>
    agrupar(e, tipo).map((g) => ({
      id: idGrupo(tipo, g.grupo), rotulo: g.grupo, detalhe: plural(g.total, 'item', 'itens'), rota: rotas.sala(sala, { grupo: g.grupo }),
    }));
  objetos.push(...distribuir('biblioteca', 'estante', estantes('habilidade', 'biblioteca'), grade(C.biblioteca, 1, 0, 3, 5, 5, 2), 2, 2));
  objetos.push(...distribuir('memoria', 'estante', estantes('memoria', 'memoria'), grade(C.memoria, 1, 0, 3, 5, 4, 2), 2, 2));

  const gavetas: Item[] = e.meses.map((m) => ({
    id: `mes:${m.mes}`, rotulo: nomeMes(m.mes), detalhe: plural(m.conversas, 'conversa', 'conversas'), rota: rotas.sala('arquivo', { mes: m.mes }),
  }));
  if (e.totais.automaticas) {
    gavetas.unshift({
      id: 'automaticas', rotulo: 'Automáticas', detalhe: plural(e.totais.automaticas, 'tarefa', 'tarefas'), rota: rotas.sala('arquivo', { automaticas: '1' }),
    });
  }
  gavetas.unshift({
    id: 'arquivo:todas', rotulo: 'Todas', detalhe: plural(e.totais.conversas, 'conversa', 'conversas'), rota: rotas.sala('arquivo'),
  });
  objetos.push(...distribuir('arquivo', 'gaveta', gavetas, grade(C.arquivo, 1, 0, 4, 5, 4, 2), 2, 2));

  const planos: Item[] = e.documentos.filter((d) => d.tipo === 'plano')
    .sort((a, b) => b.alterado.localeCompare(a.alterado))
    .map((d) => ({ id: `doc:${d.id}`, rotulo: d.titulo, detalhe: 'plano', rota: rotas.doc(d.id) }));
  objetos.push(...distribuir('planos', 'plano', planos, grade(C.planos, 1, 2, 4, 3, 3, 2), 2, 1));

  const decorar = (arte: Arte, x: number, y: number, l = 1, a = 1) =>
    objetos.push({ id: `decoracao:${arte}:${x},${y}`, sala: null, arte, x, y, l, a, rotulo: '', detalhe: '', rota: null, acesso: [], ativo: false });
  for (const [x, y] of [[1, 15], [46, 15], [19, 15], [30, 15], [31, 31], [1, 31], [46, 31], [15, 11], [31, 11], [46, 11], [1, 47], [30, 47], [46, 47], [33, 47]] as const) decorar('planta', x, y);
  decorar('cafe', 11, 15, 3, 1);
  decorar('sofa', 33, 15, 3, 1);

  const bloqueado = Array.from({ length: ALTURA }, (_, y) => Array.from({ length: LARGURA }, (_, x) => !ehPiso(x, y)));
  for (const o of objetos) {
    for (let y = o.y; y < o.y + o.a; y++) for (let x = o.x; x < o.x + o.l; x++) bloqueado[y]![x] = true;
  }

  // Quem está com conversa aberta senta atrás da mesa do projeto (até três por mesa).
  const pessoas: Pessoa[] = [];
  const porMesa = new Map<string, number>();
  for (const v of e.vivas) {
    const mesa = objetos.find((o) => o.id === `projeto:${v.projeto}`) ?? objetos.find((o) => o.id === 'trabalho:mais');
    if (!mesa) continue;
    const n = porMesa.get(mesa.id) ?? 0;
    if (n >= 3) continue;
    porMesa.set(mesa.id, n + 1);
    pessoas.push({
      id: v.id, nome: v.nome, movel: mesa.id, rota: rotas.conversa(v.id), ocupada: v.ocupada,
      balao: v.ocupada ? BALOES.trabalhando! : { texto: 'esperando você', tom: 'atencao' },
      x: mesa.x + [1, 0, 2][n]!, y: mesa.y - 1,
    });
  }
  for (const p of pessoas) bloqueado[p.y]![p.x] = true;

  // Cada funcionário fica no meio da mesa dele, com ou sem pedido.
  const urgencia: EstadoTarefa[] = ['esperando', 'erro', 'trabalhando', 'pronta', 'parada'];
  for (const d of time) {
    const mesa = objetos.find((o) => o.id === `funcionario:${d.id}`);
    if (!mesa) continue;
    const t = equipe.filter((x) => x.funcionario === d.id && (x.estado === 'trabalhando' || x.estado === 'esperando' || !x.vista))
      .sort((a, b) => urgencia.indexOf(a.estado) - urgencia.indexOf(b.estado))[0];
    mesa.ativo = t?.estado === 'trabalhando';
    if (t) {
      mesa.rota = rotas.funcionario(d.id, t.id);
      mesa.detalhe = t.titulo;
    }
    pessoas.push({ id: `f:${d.titulo}`, nome: mesa.rotulo, movel: mesa.id, rota: mesa.rota!, balao: (t && BALOES[t.estado]) ?? null, ocupada: mesa.ativo, x: mesa.x + 0.5, y: mesa.y - 1 });
    bloqueado[mesa.y - 1]![mesa.x] = true;
    bloqueado[mesa.y - 1]![mesa.x + 1] = true;
  }

  return { objetos, pessoas, bloqueado, inicio: { x: 24, y: 17 } };
}

/** Menor caminho em tiles, sem a posição inicial; null se não houver. */
export function caminho(bloqueado: boolean[][], de: Ponto, ate: Ponto): Ponto[] | null {
  if (bloqueado[ate.y]?.[ate.x] !== false) return null;
  const chave = (p: Ponto) => p.y * LARGURA + p.x;
  const veio = new Map<number, Ponto | null>([[chave(de), null]]);
  const fila = [de];
  for (let i = 0; i < fila.length; i++) {
    const p = fila[i]!;
    if (p.x === ate.x && p.y === ate.y) {
      const volta: Ponto[] = [];
      for (let q: Ponto | null = p; q; q = veio.get(chave(q)) ?? null) volta.push(q);
      return volta.reverse().slice(1);
    }
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const v = { x: p.x + dx, y: p.y + dy };
      if (bloqueado[v.y]?.[v.x] !== false || veio.has(chave(v))) continue;
      veio.set(chave(v), p);
      fila.push(v);
    }
  }
  return null;
}

/** Móvel que representa uma rota, para levar o avatar até lá. */
export function objetoDaRota(planta: Planta, e: Escritorio, hash: string, projetoDaConversa?: string): Objeto | null {
  const direto = planta.objetos.find((o) => o.rota === hash);
  if (direto) return direto;
  const achar = (id: string) => planta.objetos.find((o) => o.id === id);
  const pessoa = /^#\/funcionario\/([^?]+)/.exec(hash)?.[1];
  if (pessoa) return achar(`funcionario:${pessoa}`) ?? achar('equipe:mais') ?? null;
  const nota = e.documentos.find((d) => d.tipo === 'nota' && rotas.nota(d.id) === hash);
  if (nota) return achar(idGrupo('nota', nota.grupo)) ?? achar('obsidian:mais') ?? null;
  const pasta = hash.startsWith('#/obsidian?') ? new URLSearchParams(hash.split('?')[1]).get('pasta') : null;
  if (pasta) return achar(idGrupo('nota', pasta.split('/')[0]!)) ?? achar('obsidian:mais') ?? null;
  const doc = e.documentos.find((d) => rotas.doc(d.id) === hash);
  if (doc) {
    if (doc.tipo === 'plano') return achar('planos:mais') ?? null;
    return achar(idGrupo(doc.tipo, doc.grupo)) ?? achar(doc.tipo === 'memoria' ? 'memoria:mais' : 'biblioteca:mais') ?? null;
  }
  if (projetoDaConversa) return achar(`projeto:${projetoDaConversa}`) ?? achar('automaticas') ?? null;
  const sala = SALAS.find((s) => hash.startsWith(`#/${s.id}`));
  return (sala && planta.objetos.find((o) => o.sala === sala.id)) ?? null;
}

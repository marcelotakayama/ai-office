// O endereço (#/...) diz o que está aberto no painel. Mapa, busca e painéis só trocam de rota.
export type Sala = 'trabalho' | 'arquivo' | 'biblioteca' | 'memoria' | 'planos' | 'equipe' | 'obsidian';

export const SALAS: { id: Sala; nome: string }[] = [
  { id: 'trabalho', nome: 'Área de trabalho' },
  { id: 'arquivo', nome: 'Arquivo' },
  { id: 'biblioteca', nome: 'Biblioteca' },
  { id: 'memoria', nome: 'Sala de memória' },
  { id: 'planos', nome: 'Sala de planos' },
  { id: 'equipe', nome: 'Equipe' },
  { id: 'obsidian', nome: 'Obsidian' },
];

export interface Rota {
  tela: Sala | 'projeto' | 'conversa' | 'doc' | 'nota' | 'funcionario' | null;
  id: string;
  filtros: URLSearchParams;
}

export function lerRota(hash: string): Rota {
  const [caminho = '', filtros = ''] = hash.replace(/^#\/?/, '').split('?');
  const [tela = '', id = ''] = caminho.split('/');
  const valida = SALAS.some((s) => s.id === tela) || ['projeto', 'conversa', 'doc', 'nota', 'funcionario'].includes(tela);
  let decodificado = '';
  try {
    decodificado = decodeURIComponent(id);
  } catch {
    // endereço digitado errado: trata como sem id
  }
  return { tela: valida ? (tela as Rota['tela']) : null, id: decodificado, filtros: new URLSearchParams(filtros) };
}

export const rotas = {
  sala: (s: Sala, filtros: Record<string, string> = {}) => {
    const f = new URLSearchParams(filtros).toString();
    return `#/${s}${f ? `?${f}` : ''}`;
  },
  projeto: (id: string) => `#/projeto/${id}`,
  conversa: (id: string, seq?: number) => `#/conversa/${encodeURIComponent(id)}${seq ? `?em=${seq}` : ''}`,
  doc: (id: string) => `#/doc/${id}`,
  nota: (id: string) => `#/nota/${id}`,
  funcionario: (id: string, tarefa?: string) => `#/funcionario/${id}${tarefa ? `?tarefa=${tarefa}` : ''}`,
};

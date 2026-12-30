export type TipoDocumento = 'habilidade' | 'memoria' | 'plano' | 'nota';

export interface Conversa {
  id: string;
  titulo: string;
  projeto: string;
  projetoNome: string;
  cwd: string;
  branch: string | null;
  inicio: string | null;
  fim: string | null;
  mensagens: number;
  automatica: boolean;
  pai: string | null;
  subagentes: number;
}

export interface Mensagem {
  seq: number;
  papel: 'voce' | 'claude' | 'ferramenta';
  texto: string;
  quando: string | null;
}

export interface Projeto {
  id: string;
  nome: string;
  cwd: string;
  conversas: number;
  ultima: string | null;
}

export interface Documento {
  id: string;
  tipo: TipoDocumento;
  titulo: string;
  descricao: string;
  /** Estante ou gaveta em que o documento fica. */
  grupo: string;
  /** Como chamar, no caso de skills e comandos. */
  invocacao: string | null;
  caminho: string;
  alterado: string;
  conversa: string | null;
  /** Pasta dentro do vault, só nas notas; vazio na raiz. */
  pasta: string | null;
}

export interface DocumentoCompleto extends Documento {
  corpo: string;
}

/** Nota do Obsidian com as ligações resolvidas. */
export interface Nota extends DocumentoCompleto {
  propriedades: Record<string, unknown>;
  links: Record<string, string>;
  imagens: Record<string, string>;
  citadaPor: { id: string; titulo: string; pasta: string }[];
}

export type EstadoTarefa = 'trabalhando' | 'esperando' | 'pronta' | 'parada' | 'erro';

export interface Pendencia {
  id: string;
  tipo: 'permissao' | 'pergunta';
  ferramenta: string;
  campos: { nome: string; valor: string }[];
  /** O que passa a ser liberado ao escolher "sempre nesta conversa". */
  regras: string[];
  perguntas?: { question: string; header: string; multiSelect?: boolean; options: { label: string; description: string }[] }[];
}

export interface RespostaPendencia {
  pendencia: string;
  decisao: 'permitir' | 'sempre' | 'negar';
  motivo?: string;
  respostas?: Record<string, string>;
}

export interface ResumoTarefa {
  id: string;
  /** Id do documento da skill que atende. */
  funcionario: string;
  titulo: string;
  cwd: string;
  criada: string;
  atualizada: string;
  estado: EstadoTarefa;
  vista: boolean;
  pendencias: number;
}

export interface Tarefa extends Omit<ResumoTarefa, 'pendencias'> {
  pendencias: Pendencia[];
  erro: string | null;
  mensagens: Mensagem[];
}

export interface ConversaViva {
  id: string;
  nome: string;
  cwd: string;
  projeto: string;
  ocupada: boolean;
}

export interface Escritorio {
  projetos: Projeto[];
  documentos: Documento[];
  meses: { mes: string; conversas: number }[];
  vivas: ConversaViva[];
  totais: { conversas: number; automaticas: number; subagentes: number };
  indexando: boolean;
  vaultDisponivel: boolean;
}

export interface PaginaConversas {
  total: number;
  itens: Conversa[];
}

export interface ResultadoBusca {
  tipo: 'conversa' | TipoDocumento;
  ref: string;
  titulo: string;
  detalhe: string;
  /** Trecho com o termo entre \u0001 e \u0002. */
  trecho: string;
  /** Mensagem em que o termo apareceu. */
  seq?: number;
}

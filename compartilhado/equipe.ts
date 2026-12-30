import type { Documento } from './tipos.ts';

/** Skills criadas na conta do claude.ai. A sincronização às vezes as entrega como skill e às vezes como plugin. */
export const GRUPO_CONTA = 'Skills da sua conta';
/** Grupos de skills que trabalham na sala da equipe, na ordem das mesas. */
export const GRUPOS_EQUIPE = [GRUPO_CONTA, 'Suas skills'];
/** Só faz sentido dentro da conversa que está sendo encerrada. */
const FORA_DA_EQUIPE = ['salvar-tudo-e-desligar'];

export const ehFuncionario = (d: Pick<Documento, 'tipo' | 'invocacao' | 'grupo' | 'titulo'>): boolean =>
  d.tipo === 'habilidade' && !!d.invocacao && GRUPOS_EQUIPE.includes(d.grupo) && !FORA_DA_EQUIPE.includes(d.titulo);

import type { Mensagem } from '../../compartilhado/tipos.ts';

export type Bloco = Mensagem | { seq: number; acoes: Mensagem[] };

/** Junta ações seguidas em um bloco só, para a conversa não virar uma lista de comandos. */
export function agruparMensagens(lista: Mensagem[]): Bloco[] {
  const saida: Bloco[] = [];
  for (const m of lista) {
    const ultimo = saida.at(-1);
    if (m.papel !== 'ferramenta') saida.push(m);
    else if (ultimo && 'acoes' in ultimo) ultimo.acoes.push(m);
    else saida.push({ seq: m.seq, acoes: [m] });
  }
  return saida;
}

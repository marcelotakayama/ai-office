import path from 'node:path';
import type { Acesso } from '../acesso.ts';

export interface SessaoAberta {
  id: string;
  nome: string;
  cwd: string;
  ocupada: boolean;
}

function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0); // sinal 0 só pergunta se o processo existe
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function lerSessoesAbertas(acesso: Acesso, claude: string, vivo = processoVivo): Promise<SessaoAberta[]> {
  const pasta = path.join(claude, 'sessions');
  const saida: SessaoAberta[] = [];
  for (const i of await acesso.nomes(pasta)) {
    if (i.pasta || !/^\d+\.json$/.test(i.nome)) continue;
    try {
      const o = JSON.parse(await acesso.texto(path.join(pasta, i.nome)));
      if (typeof o.sessionId !== 'string' || !vivo(Number(o.pid))) continue;
      saida.push({ id: o.sessionId, nome: String(o.name ?? ''), cwd: String(o.cwd ?? ''), ocupada: o.status === 'busy' });
    } catch {
      // O arquivo pode estar sendo escrito agora; a próxima leitura resolve.
    }
  }
  return saida;
}

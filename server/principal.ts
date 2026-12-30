import path from 'node:path';
import { Acesso } from './acesso.ts';
import { criarApp } from './app.ts';
import { carregarConfig } from './config.ts';
import { Equipe } from './equipe.ts';
import { abrirBanco, Indice } from './indice.ts';

const config = carregarConfig();
const indice = new Indice(abrirBanco(path.join(config.dados, 'indice.db')), new Acesso(), config.claude, config.vault);
let aviso: NodeJS.Timeout | null = null;
const equipe = new Equipe({
  arquivo: path.join(config.dados, 'equipe.json'),
  pasta: config.pastaEquipe,
  vault: config.vault,
  executavel: config.executavel,
  historico: (id) => indice.mensagens(id, { limite: 500 }),
  // Junta avisos muito próximos em um só.
  avisar: () => {
    aviso ??= setTimeout(() => {
      aviso = null;
      app.avisar('equipe');
    }, 120);
  },
});
indice.daEquipe = () => equipe.ids();
for (const s of ['SIGINT', 'SIGTERM'] as const) {
  process.on(s, () => {
    equipe.encerrarTudo();
    process.exit(0);
  });
}

const app = criarApp(indice, {
  equipe, porta: config.porta, estaticos: path.resolve(import.meta.dirname, '../dist') });

await app.servidor.listen({ host: '127.0.0.1', port: config.porta });
console.log(`AI Office em http://127.0.0.1:${config.porta}`);

/** Repete sem sobrepor: a próxima rodada só é marcada quando a anterior termina. */
function repetir(ms: number, tarefa: () => Promise<boolean>): void {
  const rodada = async () => {
    try {
      if (await tarefa()) app.avisar();
    } catch (e) {
      console.error('Falha ao atualizar:', (e as Error).message);
    }
    setTimeout(rodada, ms);
  };
  void rodada();
}

repetir(2_000, () => indice.atualizarAbertas());
let primeira = true;
repetir(5_000, async () => {
  const t = performance.now();
  const mudou = await indice.atualizar();
  if (primeira) {
    const { totais } = indice.escritorio();
    console.log(`Índice pronto em ${((performance.now() - t) / 1000).toFixed(1)} s:`, totais);
    primeira = false;
    return true;
  }
  return mudou;
});

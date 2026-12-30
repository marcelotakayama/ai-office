import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export interface Config {
  claude: string;
  vault: string | null;
  dados: string;
  porta: number;
  /** Claude Code usado pela equipe; sem ele, o SDK usa o que vem junto. */
  executavel: string | undefined;
  /** Pasta de trabalho da equipe quando nenhum projeto é escolhido. */
  pastaEquipe: string;
}

const raiz = path.resolve(import.meta.dirname, '..');

function acharClaude(): string | undefined {
  const nome = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const pastas = [path.join(homedir(), '.local', 'bin'), ...(process.env.PATH ?? '').split(path.delimiter)];
  return pastas.filter(Boolean).map((p) => path.join(p, nome)).find((p) => existsSync(p));
}

export function carregarConfig(): Config {
  const arquivo = path.join(raiz, 'config.local.json');
  const local = existsSync(arquivo)
    ? (JSON.parse(readFileSync(arquivo, 'utf8')) as { vault?: string; porta?: number; claude?: string; pastaEquipe?: string })
    : {};
  const base = process.env.LOCALAPPDATA ?? path.join(homedir(), '.local', 'share');
  return {
    claude: path.join(homedir(), '.claude'),
    vault: local.vault ?? null,
    dados: path.join(base, 'ai-office'),
    porta: local.porta ?? 4317,
    executavel: local.claude ?? acharClaude(),
    pastaEquipe: local.pastaEquipe ?? path.join(homedir(), 'AI Office'),
  };
}

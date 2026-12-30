import type Phaser from 'phaser';
import { ALTURA, COMODOS, ehPiso, LARGURA, salaEm, TILE } from './planta.ts';

type Ctx = CanvasRenderingContext2D;

const PISO: Record<string, [string, string]> = {
  trabalho: ['#b98a5e', '#a97b51'],
  biblioteca: ['#a8714a', '#97633f'],
  arquivo: ['#9aa3a0', '#8b9592'],
  planos: ['#b98a5e', '#a97b51'],
  memoria: ['#8fa597', '#81988a'],
  equipe: ['#b9a07c', '#a88f6c'],
  obsidian: ['#7d72a3', '#71669a'],
  corredor: ['#c9bda4', '#bbae94'],
};
const LIVROS = ['#c8622d', '#4aa56c', '#3aa7a3', '#e7dcc0', '#8a5a8f', '#d8a13a', '#5b6f8f'];

/** Sequência fixa por semente, para o desenho não mudar a cada carga. */
function sorteio(semente: number): () => number {
  let s = semente;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

function ret(c: Ctx, cor: string, x: number, y: number, l: number, a: number): void {
  c.fillStyle = cor;
  c.fillRect(x, y, l, a);
}

function criar(cena: Phaser.Scene, nome: string, l: number, a: number, desenhar: (c: Ctx) => void): void {
  if (cena.textures.exists(nome)) return;
  const t = cena.textures.createCanvas(nome, l, a)!;
  desenhar(t.getContext());
  t.refresh();
}

function fundo(c: Ctx): void {
  const r = sorteio(7);
  for (let y = 0; y < ALTURA; y++) {
    for (let x = 0; x < LARGURA; x++) {
      const px = x * TILE;
      const py = y * TILE;
      if (ehPiso(x, y)) {
        const sala = salaEm(x, y) ?? 'corredor';
        const [claro, escuro] = PISO[sala]!;
        ret(c, claro, px, py, TILE, TILE);
        if (sala === 'corredor' || sala === 'arquivo' || sala === 'memoria' || sala === 'obsidian') {
          ret(c, escuro, px, py + 15, TILE, 1);
          ret(c, escuro, px + 15, py, 1, TILE);
        } else {
          for (let k = 0; k < 4; k++) {
            ret(c, escuro, px, py + k * 4 + 3, TILE, 1);
            if (r() < 0.45) ret(c, escuro, px + Math.floor(r() * 15), py + k * 4, 1, 3);
          }
        }
        if (!ehPiso(x, y - 1)) ret(c, 'rgba(40,25,20,.22)', px, py, TILE, 3);
        continue;
      }
      const face = ehPiso(x, y + 1) ? 1 : ehPiso(x, y + 2) ? 2 : 0;
      if (face) {
        ret(c, '#d9cba8', px, py, TILE, TILE);
        if (face === 2) ret(c, '#efe4c6', px, py, TILE, 2);
        else {
          ret(c, '#a88f68', px, py + 12, TILE, 4);
          ret(c, '#c2ad83', px, py + 12, TILE, 1);
        }
        continue;
      }
      let perto = false;
      for (let dy = -1; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) if (ehPiso(x + dx, y + dy)) perto = true;
      if (!perto) continue;
      ret(c, '#6d5c4c', px, py, TILE, TILE);
      ret(c, '#7d6b59', px + 2, py + 2, TILE - 4, TILE - 4);
    }
  }
  // Tapetes
  const tapete = (x: number, y: number, l: number, a: number, cor: string, borda: string) => {
    ret(c, borda, x * TILE, y * TILE, l * TILE, a * TILE);
    ret(c, cor, x * TILE + 3, y * TILE + 3, l * TILE - 6, a * TILE - 6);
    ret(c, borda, x * TILE + 6, y * TILE + 6, l * TILE - 12, 1);
    ret(c, borda, x * TILE + 6, (y + a) * TILE - 7, l * TILE - 12, 1);
  };
  tapete(21, 16, 7, 2, '#c8622d', '#efe4c6');
  tapete(COMODOS.obsidian.x + 2, 45, 10, 2, '#4b3f73', '#c4b2ff');
  tapete(COMODOS.biblioteca.x + 4, 6, 7, 2, '#3f8f86', '#efe4c6');
}

function estante(c: Ctx, semente: number): void {
  const r = sorteio(semente);
  ret(c, '#5b3a25', 0, 0, 32, 42);
  ret(c, '#8b5d3b', 1, 1, 30, 40);
  for (let p = 0; p < 3; p++) {
    const y = 4 + p * 12;
    ret(c, '#4a2e1d', 3, y, 26, 10);
    let x = 4;
    while (x < 27) {
      const l = 2 + Math.floor(r() * 3);
      if (x + l > 28) break;
      const a = 6 + Math.floor(r() * 3);
      if (r() > 0.1) {
        ret(c, LIVROS[Math.floor(r() * LIVROS.length)]!, x, y + 10 - a, l, a);
        ret(c, 'rgba(0,0,0,.25)', x + l - 1, y + 10 - a, 1, a);
      }
      x += l;
    }
  }
  ret(c, '#a9764e', 1, 1, 30, 2);
}

/** Estante roxa com cadernos e um cristal, para a sala do Obsidian. */
function notas(c: Ctx, semente: number): void {
  const r = sorteio(semente);
  ret(c, '#2b2440', 0, 0, 32, 42);
  ret(c, '#4b3f73', 1, 1, 30, 40);
  ret(c, '#6a5b9c', 1, 1, 30, 2);
  for (let p = 0; p < 3; p++) {
    const y = 4 + p * 12;
    ret(c, '#231d36', 3, y, 26, 10);
    let x = 4;
    while (x < (p === 0 ? 17 : 26)) {
      ret(c, ['#a993f0', '#efe4c6', '#7c6bd0', '#c9bdf5', '#5b8fa8'][Math.floor(r() * 5)]!, x, y + 2 + Math.floor(r() * 2), 3, 8);
      ret(c, 'rgba(0,0,0,.3)', x + 2, y + 3, 1, 7);
      x += 3;
    }
  }
  cristal(c, 20, 5);
}

function cristal(c: Ctx, x: number, y: number): void {
  ret(c, '#8b6cf0', x + 2, y, 3, 9);
  ret(c, '#8b6cf0', x, y + 3, 7, 5);
  ret(c, '#c4b2ff', x + 2, y + 1, 1, 6);
  ret(c, '#5a3fc0', x + 5, y + 4, 2, 4);
}

function gaveta(c: Ctx): void {
  for (const x of [1, 17]) {
    ret(c, '#3f4a50', x, 0, 14, 36);
    ret(c, '#8c9aa0', x + 1, 1, 12, 34);
    ret(c, '#b3bfc3', x + 1, 1, 12, 2);
    for (let p = 0; p < 3; p++) {
      ret(c, '#74838a', x + 2, 5 + p * 10, 10, 9);
      ret(c, '#efe4c6', x + 4, 7 + p * 10, 6, 2);
      ret(c, '#3f4a50', x + 5, 11 + p * 10, 4, 1);
    }
  }
}

function monitor(c: Ctx, ligado: boolean): void {
  if (ligado) ret(c, 'rgba(120,230,210,.35)', 0, 0, 16, 11);
  ret(c, '#2f3438', 2, 1, 12, 8);
  ret(c, '#4a5258', 3, 2, 10, 6);
  ret(c, ligado ? '#7ff0d5' : '#6b747a', 7, 4, 2, 2);
  ret(c, '#2f3438', 7, 9, 2, 2);
  ret(c, '#2f3438', 5, 11, 6, 1);
}

function papel(c: Ctx): void {
  ret(c, '#f7f1df', 0, 0, 10, 7);
  ret(c, '#3aa7a3', 1, 1, 5, 1);
  ret(c, '#a89e86', 1, 3, 8, 1);
  ret(c, '#a89e86', 1, 5, 6, 1);
}

export function criarTexturas(cena: Phaser.Scene): void {
  criar(cena, 'fundo', LARGURA * TILE, ALTURA * TILE, fundo);
  for (let i = 0; i < 6; i++) criar(cena, `estante${i}`, 32, 42, (c) => estante(c, 31 + i * 97));
  for (let i = 0; i < 4; i++) criar(cena, `notas${i}`, 32, 42, (c) => notas(c, 53 + i * 71));
  criar(cena, 'gaveta', 32, 36, gaveta);
  criar(cena, 'monitor', 16, 12, (c) => monitor(c, false));
  criar(cena, 'monitor-ligado', 16, 12, (c) => monitor(c, true));
  criar(cena, 'papel', 10, 7, papel);
  criar(cena, 'sombra', 12, 4, (c) => {
    c.fillStyle = 'rgba(30,20,15,.35)';
    c.beginPath();
    c.ellipse(6, 2, 6, 2, 0, 0, Math.PI * 2);
    c.fill();
  });
}

/** As folhas da Kenney têm tiles de 16 px com 1 px entre eles. */
export function recortar(cena: Phaser.Scene, folha: string, colunas: number, linhas: number): void {
  const t = cena.textures.get(folha);
  for (let y = 0; y < linhas; y++) for (let x = 0; x < colunas; x++) {
    const nome = `${x},${y}`;
    if (!t.has(nome)) t.add(nome, 0, x * 17, y * 17, x === 26 && folha === 'interior' ? 15 : 16, 16);
  }
}

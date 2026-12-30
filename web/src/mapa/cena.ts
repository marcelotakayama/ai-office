import Phaser from 'phaser';
import { SALAS, type Sala } from '../rotas.ts';
import { ALTURA, caminho, LARGURA, type Objeto, type Pessoa, type Planta, type Ponto, TILE } from './planta.ts';
import { criarTexturas, recortar } from './texturas.ts';

const VELOCIDADE = 105;
const FONTE = '"Bahnschrift", "Segoe UI", sans-serif';
const PLACAS: Record<Sala, Ponto> = {
  biblioteca: { x: 8.5, y: 1 }, arquivo: { x: 24.5, y: 1 }, planos: { x: 40, y: 1 }, trabalho: { x: 7, y: 20 }, memoria: { x: 44, y: 20 },
  equipe: { x: 7, y: 33 }, obsidian: { x: 44, y: 33 },
};
const TECLAS: Record<string, Ponto> = {
  ArrowUp: { x: 0, y: -1 }, KeyW: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, KeyS: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, KeyA: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, KeyD: { x: 1, y: 0 },
};

export interface Avisos {
  perto(o: Objeto | null): void;
  interagir(o: Objeto): void;
  pessoa(p: Pessoa): void;
}

const semente = (t: string) => [...t].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
const curto = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function digitando(): boolean {
  const e = document.activeElement;
  return e instanceof HTMLElement && (e.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName));
}

export class Cena extends Phaser.Scene {
  avisos: Avisos;
  planta: Planta | null = null;
  #pronta = false;
  /** Pedido de ir a um móvel feito antes de o mapa carregar. */
  #pendente: (() => void) | null = null;
  #moveis: Phaser.GameObjects.GameObject[] = [];
  #jogador!: Phaser.GameObjects.Container;
  #realce!: Phaser.GameObjects.Graphics;
  #teclas = new Set<string>();
  #rota: Ponto[] = [];
  #aoChegar: (() => void) | null = null;
  #perto: Objeto | null = null;
  #passo = 0;
  #calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(avisos: Avisos) {
    super('escritorio');
    this.avisos = avisos;
  }

  preload(): void {
    this.load.image('interior', '/arte/interior.png');
    this.load.image('personagens', '/arte/personagens.png');
  }

  create(): void {
    recortar(this, 'interior', 27, 18);
    recortar(this, 'personagens', 54, 12);
    criarTexturas(this);
    this.add.image(0, 0, 'fundo').setOrigin(0).setDepth(-10);
    // Quadros nas paredes
    for (const [q, x, y] of [
      ['19,13', 3, 1], ['19,12', 13, 1], ['19,14', 29, 1], ['18,0', 35, 1], ['20,12', 45, 1], ['19,13', 22, 20], ['19,12', 27, 20], ['17,13', 35, 20], ['19,14', 22, 33], ['19,13', 27, 33], ['18,13', 35, 33],
    ] as const) this.add.image(x * TILE, y * TILE + 2, 'interior', q).setOrigin(0).setDepth(-5);
    for (const s of SALAS) {
      const p = PLACAS[s.id];
      this.#texto(p.x * TILE, p.y * TILE + 9, s.nome, 9, '#4a2e1d').setOrigin(0.5).setDepth(-4);
    }
    this.#realce = this.add.graphics().setDepth(5000);
    this.#jogador = this.#pessoa('0,0', '3,6', '8,0', '19,1').setPosition(24.5 * TILE, 17.9 * TILE);

    const cam = this.cameras.main;
    cam.setBackgroundColor('#26343a');
    cam.setBounds(-3 * TILE, -2 * TILE, (LARGURA + 6) * TILE, (ALTURA + 4) * TILE);
    cam.setZoom(this.scale.width < 700 ? 2 : 3);
    cam.startFollow(this.#jogador, false, this.#calmo ? 1 : 0.12, this.#calmo ? 1 : 0.12);

    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      cam.setZoom(Phaser.Math.Clamp(cam.zoom - Math.sign(dy) * 0.5, 1, 5));
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      (document.activeElement as HTMLElement | null)?.blur();
      const m = cam.getWorldPoint(p.x, p.y);
      this.#clicar(m.x, m.y);
    });
    const baixo = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || digitando()) return;
      if (TECLAS[e.code]) {
        e.preventDefault();
        this.#teclas.add(e.code);
        this.#rota = [];
        this.#aoChegar = null;
      } else if (e.code === 'KeyE' && !e.repeat && this.#perto) {
        e.preventDefault(); // o "e" não pode cair no campo de texto que vai abrir
        this.avisos.interagir(this.#perto);
      }
    };
    const cima = (e: KeyboardEvent) => this.#teclas.delete(e.code);
    const soltar = () => this.#teclas.clear();
    addEventListener('keydown', baixo);
    addEventListener('keyup', cima);
    addEventListener('blur', soltar);
    this.events.once('destroy', () => {
      removeEventListener('keydown', baixo);
      removeEventListener('keyup', cima);
      removeEventListener('blur', soltar);
    });
    this.#pronta = true;
    if (this.planta) this.#montar();
    this.#pendente?.();
    this.#pendente = null;
  }

  definir(planta: Planta): void {
    this.planta = planta;
    if (this.#pronta) this.#montar();
  }

  #texto(x: number, y: number, t: string, tamanho: number, cor: string): Phaser.GameObjects.Text {
    return this.add.text(x, y, t, { fontFamily: FONTE, fontSize: `${tamanho}px`, color: cor, resolution: 6 });
  }

  #pessoa(corpo: string, calca: string, camisa: string, cabelo: string): Phaser.GameObjects.Container {
    const sombra = this.add.image(0, 0, 'sombra');
    const camadas = [corpo, calca, camisa, cabelo].map((q) => this.add.image(0, 0, 'personagens', q).setOrigin(0.5, 1));
    return this.add.container(0, 0, [sombra, ...camadas]);
  }

  #montar(): void {
    for (const m of this.#moveis) m.destroy();
    this.#moveis = [];
    const por = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.#moveis.push(o);
      return o;
    };
    const tile = (q: string, x: number, y: number, prof: number) =>
      por(this.add.image(x * TILE, y * TILE, 'interior', q).setOrigin(0).setDepth(prof));

    const ocupadas = new Set(this.planta!.pessoas.map((p) => `${p.x},${p.y}`));
    for (const o of this.planta!.objetos) {
      const base = (o.y + o.a) * TILE;
      const cx = (o.x + o.l / 2) * TILE;
      if (o.arte === 'estante') por(this.add.image(cx, base, `estante${semente(o.id) % 6}`).setOrigin(0.5, 1).setDepth(base));
      else if (o.arte === 'notas') por(this.add.image(cx, base, `notas${semente(o.id) % 4}`).setOrigin(0.5, 1).setDepth(base));
      else if (o.arte === 'funcionario') {
        ['0,0', '2,0'].forEach((q, i) => tile(q, o.x + i, o.y, base));
        por(this.add.image((o.x + 1.65) * TILE, o.y * TILE + 7, o.ativo ? 'monitor-ligado' : 'monitor').setOrigin(0.5, 1).setScale(0.8).setDepth(base + 0.1));
      } else if (o.arte === 'gaveta') por(this.add.image(cx, base, 'gaveta').setOrigin(0.5, 1).setDepth(base));
      else if (o.arte === 'mesa') {
        if (!ocupadas.has(`${o.x + 1},${o.y - 1}`)) tile('0,2', o.x + 1, o.y - 0.7, base - 17);
        ['0,0', '1,0', '2,0'].forEach((q, i) => tile(q, o.x + i, o.y, base));
        por(this.add.image((o.x + 2.5) * TILE, o.y * TILE + 7, o.ativo ? 'monitor-ligado' : 'monitor').setOrigin(0.5, 1).setDepth(base + 0.1));
      } else if (o.arte === 'plano') {
        ['3,0', '4,0'].forEach((q, i) => tile(q, o.x + i, o.y, base));
        por(this.add.image(cx, o.y * TILE + 5, 'papel').setDepth(base + 0.1));
      } else if (o.arte === 'planta') tile(semente(o.id) % 2 ? '16,0' : '17,0', o.x, o.y, base);
      else if (o.arte === 'cafe') ['5,12', '6,12', '8,12'].forEach((q, i) => tile(q, o.x + i, o.y, base));
      else if (o.arte === 'sofa') ['4,7', '5,7', '7,7'].forEach((q, i) => tile(q, o.x + i, o.y, base));
      if (o.rota) {
        por(this.#texto(cx, base + 1, curto(o.rotulo, o.arte === 'funcionario' ? 23 : o.l === 2 ? 17 : 20), o.l === 2 ? 5 : 5.5, '#fff8e6')
          .setOrigin(0.5, 0).setBackgroundColor('rgba(38,30,26,.82)').setPadding(2, 1, 2, 1).setDepth(base + 0.2));
      }
    }
    for (const p of this.planta!.pessoas) {
      const s = semente(p.id);
      const c = por(this.#pessoa(`0,${s % 3}`, '3,6', ['12,0', '16,0', '8,5', '12,5', '16,5', '7,3'][(s >>> 3) % 6]!, `${19 + 4 * ((s >>> 5) % 2)},${[0, 4, 8][(s >>> 7) % 3]}`));
      const y = (p.y + 1) * TILE + 3;
      c.setPosition((p.x + 0.5) * TILE, y).setDepth(y - 4);
      if (!p.balao) continue;
      const [cor, fundo] = { ativo: ['#0d5c4c', '#fff8e6'], atencao: ['#fff8e6', '#b0441a'], pronto: ['#fff8e6', '#0d6a5c'] }[p.balao.tom] as [string, string];
      const balao = por(this.#texto((p.x + 0.5) * TILE, y - 19, p.balao.texto, 5, cor)
        .setOrigin(0.5, 1).setBackgroundColor(fundo).setPadding(3, 1.5, 3, 1.5).setDepth(4100));
      if (this.#calmo) continue;
      if (p.ocupada) por2(this.tweens.add({ targets: c, scaleY: 0.95, duration: 380, yoyo: true, repeat: -1 }), c);
      por2(this.tweens.add({ targets: balao, y: '-=1.5', duration: 760, yoyo: true, repeat: -1 }), balao);
    }
    this.#perto = null;
    this.#verPerto(true);
  }

  #clicar(x: number, y: number): void {
    if (!this.planta) return;
    const pessoa = this.planta.pessoas.find((p) => Math.abs(x - (p.x + 0.5) * TILE) < 9 && y > p.y * TILE - 8 && y < (p.y + 1) * TILE);
    if (pessoa) {
      const movel = this.planta.objetos.find((o) => o.id === pessoa.movel);
      if (movel) this.irPara(movel, () => this.avisos.pessoa(pessoa));
      return;
    }
    const o = this.planta.objetos.find(
      (o) => o.rota && x >= o.x * TILE && x < (o.x + o.l) * TILE && y >= o.y * TILE - 8 && y < (o.y + o.a) * TILE + 9,
    );
    if (o) this.irPara(o, () => this.avisos.interagir(o));
    else this.#andarAte({ x: Math.floor(x / TILE), y: Math.floor(y / TILE) }, null);
  }

  /** Leva o avatar até um móvel e chama `aoChegar` no fim. */
  irPara(o: Objeto, aoChegar?: () => void): void {
    if (!this.planta || !this.#pronta) {
      this.#pendente = () => this.irPara(o, aoChegar);
      return;
    }
    const de = this.#tile();
    const opcoes = o.acesso.map((a) => ({ a, c: caminho(this.planta!.bloqueado, de, a) })).filter((r) => r.c);
    opcoes.sort((a, b) => a.c!.length - b.c!.length);
    if (opcoes[0]) this.#andarAte(opcoes[0].a, aoChegar ?? null);
    else aoChegar?.();
  }

  #andarAte(p: Ponto, aoChegar: (() => void) | null): void {
    const c = caminho(this.planta!.bloqueado, this.#tile(), p);
    if (!c) return;
    this.#rota = c;
    this.#aoChegar = aoChegar;
    if (c.length === 0) this.#chegar();
  }

  #chegar(): void {
    const f = this.#aoChegar;
    this.#aoChegar = null;
    f?.();
  }

  #tile(): Ponto {
    return { x: Math.floor(this.#jogador.x / TILE), y: Math.floor((this.#jogador.y - 3) / TILE) };
  }

  #bate(x: number, y: number): boolean {
    const b = this.planta!.bloqueado;
    return [[-5, -5], [5, -5], [-5, -1], [5, -1]].some(([dx, dy]) => b[Math.floor((y + dy!) / TILE)]?.[Math.floor((x + dx!) / TILE)] !== false);
  }

  override update(_t: number, ms: number): void {
    if (!this.planta) return;
    const j = this.#jogador;
    let resta = (VELOCIDADE * Math.min(ms, 60)) / 1000;
    let dx = 0;
    let dy = 0;
    for (const t of this.#teclas) {
      dx += TECLAS[t]!.x;
      dy += TECLAS[t]!.y;
    }
    dx = Math.sign(dx);
    dy = Math.sign(dy);
    let andou = false;
    if (dx || dy) {
      if (dx && dy) resta *= Math.SQRT1_2;
      // Se um móvel apareceu em cima do avatar, deixa sair.
      const preso = this.#bate(j.x, j.y);
      if (dx && (preso || !this.#bate(j.x + dx * resta, j.y))) { j.x += dx * resta; andou = true; }
      if (dy && (preso || !this.#bate(j.x, j.y + dy * resta))) { j.y += dy * resta; andou = true; }
    } else if (this.#rota.length) {
      // No trajeto automático anda mais rápido, para não fazer esperar.
      resta *= this.#rota.length > 10 ? 2.6 : 1.5;
      while (resta > 0 && this.#rota.length) {
        const a = this.#rota[0]!;
        const ax = (a.x + 0.5) * TILE;
        const ay = (a.y + 0.75) * TILE;
        const d = Math.hypot(ax - j.x, ay - j.y);
        dx = Math.abs(ax - j.x) > 0.5 ? Math.sign(ax - j.x) : 0;
        if (d <= resta) {
          j.setPosition(ax, ay);
          this.#rota.shift();
        } else j.setPosition(j.x + ((ax - j.x) / d) * resta, j.y + ((ay - j.y) / d) * resta);
        resta -= d;
      }
      andou = true;
      if (!this.#rota.length) this.#chegar();
    }
    if (dx) for (const i of j.list.slice(1) as Phaser.GameObjects.Image[]) i.setFlipX(dx < 0);
    this.#passo = andou && !this.#calmo ? this.#passo + ms / 70 : 0;
    const pulo = -Math.abs(Math.sin(this.#passo)) * 1.6;
    for (const i of j.list.slice(1) as Phaser.GameObjects.Image[]) i.y = pulo;
    j.setDepth(j.y);
    this.#verPerto();
  }

  #verPerto(forcar = false): void {
    if (!this.planta) return;
    const { x, y } = this.#jogador;
    let melhor: Objeto | null = null;
    let menor = 15;
    for (const o of this.planta.objetos) {
      if (!o.rota) continue;
      const cx = Phaser.Math.Clamp(x, o.x * TILE + 2, (o.x + o.l) * TILE - 2);
      const cy = Phaser.Math.Clamp(y, o.y * TILE, (o.y + o.a) * TILE);
      const d = Math.hypot(x - cx, y - cy);
      if (d < menor) {
        menor = d;
        melhor = o;
      }
    }
    if (melhor === this.#perto && !forcar) return;
    this.#perto = melhor;
    this.#realce.clear();
    if (melhor) {
      this.#realce.lineStyle(1, 0xfff1b8, 0.95)
        .strokeRoundedRect(melhor.x * TILE - 1.5, melhor.y * TILE - 1.5, melhor.l * TILE + 3, melhor.a * TILE + 3, 3);
    }
    this.avisos.perto(melhor);
  }
}

/** Encerra a animação junto com o objeto animado. */
function por2(t: Phaser.Tweens.Tween, dono: Phaser.GameObjects.GameObject): void {
  dono.once('destroy', () => t.remove());
}

export function criarJogo(pai: HTMLElement, cena: Cena): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: pai,
    pixelArt: true,
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false },
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    scene: cena,
  });
}

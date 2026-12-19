// Fusca Baja — pista de obstáculos com suspensão independente nas 4 rodas.
// Cada aparelho simula o próprio carro; um deles é o anfitrião da partida.

import * as THREE from "three";

// ---------------------------------------------------------------- constantes do veículo
// (medidas tiradas da própria malha do Fusca.glb — frente do carro = -Z)
const V = {
  raioRoda: 0.43,
  eixoDianteiro: 1.1315,
  eixoTraseiro: 0.7925,
  larguraVia: 0.954,
  alturaCentroRoda: 0.407,
  cursoSuspensao: 0.25,
  frequenciaHz: 1.5,
  razaoAmortecimento: 0.45,
  barraEstabilizadora: 0.65,
  massa: 900,
  centroMassa: new THREE.Vector3(0, 0.42, 0),
  chassi: new THREE.Vector3(1.78, 1.45, 3.35),
  forcaMotor: 9000,
  forcaFreio: 9000,
  forcaRe: 4500,
  velocidadeMaxKmh: 90,
  anguloMaxDirecao: THREE.MathUtils.degToRad(32),
  velocidadeDirecao: 4.0,
  reducaoDirecaoVelocidade: 0.55,
  atritoLateralDianteiro: 1.6,
  atritoLateralTraseiro: 1.5,
  atritoLongitudinal: 1.8,
  resistenciaRolamento: 0.015,
  arrastoAerodinamico: 0.45,
  downforce: 10,
};
const G = 9.81;
const PASSO = 1 / 60;

const massaPorRoda = V.massa / 4;
const RIGIDEZ = massaPorRoda * Math.pow(2 * Math.PI * V.frequenciaHz, 2);
const AMORTECIMENTO = 2 * V.razaoAmortecimento * Math.sqrt(RIGIDEZ * massaPorRoda);
const COMPRESSAO_ESTATICA = Math.min(massaPorRoda * G / RIGIDEZ, V.cursoSuspensao * 0.9);
// altura do ponto de fixação, relativa ao centro de massa
const ALTURA_FIXACAO = V.alturaCentroRoda + V.cursoSuspensao - COMPRESSAO_ESTATICA - V.centroMassa.y;

// A caixa do chassi fica centrada em y=1.055 na origem do MODELO; aqui tudo é
// relativo ao centro de massa, então o centro dela desce centroMassa.y.
const CENTRO_CHASSI = new THREE.Vector3(0, 1.055 - V.centroMassa.y, 0);
const PONTOS_CHASSI = [];
for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
  PONTOS_CHASSI.push(new THREE.Vector3(
    CENTRO_CHASSI.x + sx * V.chassi.x / 2,
    CENTRO_CHASSI.y + sy * V.chassi.y / 2,
    CENTRO_CHASSI.z + sz * V.chassi.z / 2,
  ));
}
for (const sx of [-1, 1]) {
  PONTOS_CHASSI.push(new THREE.Vector3(CENTRO_CHASSI.x + sx * V.chassi.x / 2, CENTRO_CHASSI.y - V.chassi.y / 2, 0));
}

const PONTOS_RODA = [
  { x: -V.larguraVia, z: -V.eixoDianteiro, dianteira: true, esquerda: true },
  { x: V.larguraVia, z: -V.eixoDianteiro, dianteira: true, esquerda: false },
  { x: -V.larguraVia, z: V.eixoTraseiro, dianteira: false, esquerda: true },
  { x: V.larguraVia, z: V.eixoTraseiro, dianteira: false, esquerda: false },
];

// ---------------------------------------------------------------- mundo (obstáculos)
// Cada obstáculo é uma caixa, opcionalmente inclinada no eixo X.
function sorteador(semente) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function montarObstaculos() {
  const lista = [];
  const add = (nome, pos, tam, rotX = 0, tipo = "caixa") =>
    lista.push({ nome, pos, tam, rotX, tipo });

  add("chao", [0, -0.5, -45], [80, 1, 170]);
  add("muroEsq", [-40, 1.5, -45], [1, 3, 170]);
  add("muroDir", [40, 1.5, -45], [1, 3, 170]);
  add("muroLargada", [0, 1.5, 40], [80, 3, 1]);
  add("muroFundo", [0, 1.5, -130], [80, 3, 1]);

  add("lombada1", [0, 0.15, 18], [26, 0.3, 1.8]);
  add("lombada2", [0, 0.12, 12], [26, 0.24, 1.8]);

  let n = 0;
  for (let linha = 0; linha < 8; linha++) {
    const z = 2 - linha * 3.2;
    for (let col = 0; col < 6; col++) {
      const x = -9 + col * 3.6 + (linha % 2 ? 1.8 : 0);
      const altura = (linha + col) % 2 === 0 ? 0.34 : 0.22;
      add("ondulacao" + ++n, [x, altura / 2, z], [2.4, altura, 2.4]);
    }
  }

  for (let i = 0; i < 7; i++) {
    add("cone" + (i + 1), [i % 2 === 0 ? 5 : -5, 0.8, -30 - i * 5], [0.9, 1.6, 0.9], 0, "cone");
  }

  for (let i = 0; i < 4; i++) {
    add("torcao" + (i + 1), [i % 2 === 0 ? -4 : 4, 0.15, -70 - i * 5], [7, 0.3, 3]);
  }

  const r = sorteador(7);
  for (let i = 0; i < 26; i++) {
    const x = -13 + r() * 26;
    const z = -100 + r() * 8;
    const h = 0.18 + r() * 0.24;
    const l = 1.0 + r() * 1.0;
    add("pedra" + (i + 1), [x, h / 2, z], [l, h, l]);
  }

  add("rampa", [0, 1.235, -116.85], [9, 0.4, 10], THREE.MathUtils.degToRad(12));
  add("plataforma", [0, 2.27, -124.7], [9, 0.4, 6]);

  return lista;
}

export const OBSTACULOS = montarObstaculos().map((o) => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), o.rotX);
  return {
    ...o,
    centro: new THREE.Vector3(...o.pos),
    meia: new THREE.Vector3(o.tam[0] / 2, o.tam[1] / 2, o.tam[2] / 2),
    quat: q,
    quatInv: q.clone().invert(),
    raio: Math.hypot(o.tam[0], o.tam[1], o.tam[2]) / 2,
  };
});

// ---------------------------------------------------------------- raycast contra as caixas
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();

/** Lança um raio para baixo a partir de `origem`. Devolve {dist, normal} ou null. */
function raycastMundo(origem, direcao, alcance) {
  let melhor = null;
  for (const c of OBSTACULOS) {
    // descarte rápido: o raio só pode tocar a caixa se passar perto do centro dela
    if (origem.distanceToSquared(c.centro) > Math.pow(c.raio + alcance, 2)) continue;

    _o.copy(origem).sub(c.centro).applyQuaternion(c.quatInv);
    _d.copy(direcao).applyQuaternion(c.quatInv);

    let tMin = 0;
    let tMax = alcance;
    let eixoAtingido = -1;
    let sinal = 1;
    let valido = true;

    for (let eixo = 0; eixo < 3; eixo++) {
      const comp = eixo === 0 ? "x" : eixo === 1 ? "y" : "z";
      const meia = c.meia[comp];
      if (Math.abs(_d[comp]) < 1e-8) {
        if (Math.abs(_o[comp]) > meia) { valido = false; break; }
        continue;
      }
      const inv = 1 / _d[comp];
      let t1 = (-meia - _o[comp]) * inv;
      let t2 = (meia - _o[comp]) * inv;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tMin) { tMin = t1; eixoAtingido = eixo; sinal = s; }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) { valido = false; break; }
    }

    if (!valido || eixoAtingido < 0) continue;
    if (melhor && tMin >= melhor.dist) continue;

    _n.set(0, 0, 0);
    _n[eixoAtingido === 0 ? "x" : eixoAtingido === 1 ? "y" : "z"] = sinal;
    melhor = { dist: tMin, normal: _n.clone().applyQuaternion(c.quat) };
  }
  return melhor;
}

/** Empurra um ponto para fora da caixa em que estiver. Devolve {normal, profundidade} ou null. */
function penetracao(ponto) {
  let pior = null;
  for (const c of OBSTACULOS) {
    if (ponto.distanceToSquared(c.centro) > c.raio * c.raio) continue;
    _o.copy(ponto).sub(c.centro).applyQuaternion(c.quatInv);
    const dx = c.meia.x - Math.abs(_o.x);
    const dy = c.meia.y - Math.abs(_o.y);
    const dz = c.meia.z - Math.abs(_o.z);
    if (dx <= 0 || dy <= 0 || dz <= 0) continue;
    let prof = dx, eixo = "x";
    if (dy < prof) { prof = dy; eixo = "y"; }
    if (dz < prof) { prof = dz; eixo = "z"; }
    if (pior && prof <= pior.profundidade) continue;
    _n.set(0, 0, 0);
    _n[eixo] = Math.sign(_o[eixo]) || 1;
    pior = { normal: _n.clone().applyQuaternion(c.quat), profundidade: prof };
  }
  return pior;
}

// ---------------------------------------------------------------- carro
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpV3 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

export class Carro {
  constructor(cor) {
    this.pos = new THREE.Vector3(0, 1.2, 30);     // posição do CENTRO DE MASSA
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.velAng = new THREE.Vector3();
    this.cor = cor;
    this.velocidadeKmh = 0;
    this.local = false;

    const c = V.chassi;
    const m = V.massa;
    this.inercia = new THREE.Vector3(
      (m / 12) * (c.y * c.y + c.z * c.z),
      (m / 12) * (c.x * c.x + c.z * c.z),
      (m / 12) * (c.x * c.x + c.y * c.y),
    );

    this.rodas = PONTOS_RODA.map((p) => ({
      ...p,
      ancora: new THREE.Vector3(p.x, ALTURA_FIXACAO, p.z),
      compressao: 0,
      carga: 0,
      noChao: false,
      angulo: 0,
      giro: 0,
      velAngular: 0,
    }));

    // estado recebido pela rede (carros remotos)
    this.alvo = null;
    this.anterior = null;
  }

  reposicionar(x, z) {
    this.pos.set(x, 1.4, z);
    this.quat.identity();
    this.vel.set(0, 0, 0);
    this.velAng.set(0, 0, 0);
  }

  endireitar() {
    const frente = new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat);
    frente.y = 0;
    if (frente.lengthSq() < 1e-4) frente.set(0, 0, -1);
    frente.normalize();
    // Matrix4.lookAt deixa o -Z local apontando para `frente`
    this.quat.setFromRotationMatrix(
      new THREE.Matrix4().lookAt(new THREE.Vector3(), frente, new THREE.Vector3(0, 1, 0)),
    );
    this.pos.y += 0.5;
    this.vel.set(0, 0, 0);
    this.velAng.set(0, 0, 0);
  }

  // ------------------------------------------------------------ passo de física
  passo(dt, entrada) {
    const forca = new THREE.Vector3(0, -G * V.massa, 0);
    const torque = new THREE.Vector3();
    const cima = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat);

    const aplicar = (f, pontoRelativo) => {
      forca.add(f);
      torque.add(tmpV3.copy(pontoRelativo).cross(f));
    };

    // --- suspensão
    const alcance = V.cursoSuspensao + V.raioRoda;
    const baixo = cima.clone().negate();
    for (const roda of this.rodas) {
      const ancoraGlobal = roda.ancora.clone().applyQuaternion(this.quat).add(this.pos);
      const rel = ancoraGlobal.clone().sub(this.pos);
      const hit = raycastMundo(ancoraGlobal, baixo, alcance);

      roda.noChao = !!hit;
      roda.carga = 0;
      if (!hit) { roda.compressao = 0; roda.contato = null; roda.normal = null; continue; }

      const bruta = alcance - hit.dist;
      roda.compressao = THREE.MathUtils.clamp(bruta, 0, V.cursoSuspensao);
      roda.contato = ancoraGlobal.clone().addScaledVector(baixo, hit.dist);
      roda.normal = hit.normal;

      const velPonto = tmpV.copy(this.velAng).cross(rel).add(this.vel);
      const velMola = -velPonto.dot(hit.normal);
      let f = Math.max(0, RIGIDEZ * roda.compressao + AMORTECIMENTO * velMola);
      // batente: no fim do curso a mola enrijece, senão nada segura a rolagem nas curvas
      const excesso = bruta - V.cursoSuspensao * 0.9;
      if (excesso > 0) f += excesso * RIGIDEZ * 6 + Math.max(0, velMola) * AMORTECIMENTO;
      f = Math.min(f, massaPorRoda * G * 12);   // teto, para um impacto não arremessar o carro
      roda.carga = f;
      // a força vai ao longo da normal do contato: no plano não empurra o carro de lado
      aplicar(tmpV2.copy(hit.normal).multiplyScalar(f), rel);
    }

    // --- barra estabilizadora
    for (const par of [[0, 1], [2, 3]]) {
      const a = this.rodas[par[0]];
      const b = this.rodas[par[1]];
      if (!a.noChao || !b.noChao) continue;   // sem as duas no chão não há transferência
      const f = (a.compressao - b.compressao) * RIGIDEZ * V.barraEstabilizadora;
      if (a.noChao) aplicar(tmpV2.copy(cima).multiplyScalar(-f), a.ancora.clone().applyQuaternion(this.quat));
      if (b.noChao) aplicar(tmpV2.copy(cima).multiplyScalar(f), b.ancora.clone().applyQuaternion(this.quat));
    }

    // --- pneus
    const frenteCarro = new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat);
    this.velocidadeKmh = this.vel.dot(frenteCarro) * 3.6;
    const fatorVel = THREE.MathUtils.clamp(Math.abs(this.velocidadeKmh) / V.velocidadeMaxKmh, 0, 1);

    for (const roda of this.rodas) {
      // esterço (visual e direção da força)
      if (roda.dianteira) {
        const anguloMax = V.anguloMaxDirecao * (1 - V.reducaoDirecaoVelocidade * fatorVel);
        const interna = (entrada.direcao < 0 && roda.esquerda) || (entrada.direcao > 0 && !roda.esquerda);
        const alvo = -entrada.direcao * anguloMax * (interna ? 1.15 : 0.85);
        roda.angulo += (alvo - roda.angulo) * Math.min(1, V.velocidadeDirecao * dt);
      }

      if (!roda.noChao || roda.carga <= 0) {
        roda.velAngular *= 1 - Math.min(1, dt * 0.5);
        roda.giro += roda.velAngular * dt;
        continue;
      }

      const rel = roda.contato.clone().sub(this.pos);
      const velPonto = tmpV.copy(this.velAng).cross(rel).add(this.vel);

      tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), roda.angulo);
      const frente = new THREE.Vector3(0, 0, -1).applyQuaternion(tmpQ).applyQuaternion(this.quat);
      const lado = new THREE.Vector3(1, 0, 0).applyQuaternion(tmpQ).applyQuaternion(this.quat);
      const normal = roda.normal;
      frente.addScaledVector(normal, -frente.dot(normal)).normalize();
      lado.addScaledVector(normal, -lado.dot(normal)).normalize();

      const velLateral = velPonto.dot(lado);
      const velFrente = velPonto.dot(frente);

      let atritoLat = roda.dianteira ? V.atritoLateralDianteiro : V.atritoLateralTraseiro;
      if (entrada.freioMao && !roda.dianteira) atritoLat *= 0.45;
      const limiteLat = atritoLat * roda.carga;
      const forcaLateral = THREE.MathUtils.clamp(-velLateral * massaPorRoda / dt, -limiteLat, limiteLat);

      let forcaLong = 0;
      if (!roda.dianteira && entrada.acelerador > 0 && !entrada.freioMao) {
        forcaLong += entrada.acelerador * (V.forcaMotor / 2) * (1 - fatorVel);
      }
      if (entrada.freioMao && !roda.dianteira) {
        forcaLong -= THREE.MathUtils.clamp(velFrente * massaPorRoda / dt, -V.forcaFreio, V.forcaFreio);
      } else if (entrada.freio > 0) {
        if (velFrente > 0.5) {
          forcaLong -= Math.min(entrada.freio * V.forcaFreio / 4, velFrente * massaPorRoda / dt);
        } else if (!roda.dianteira) {
          forcaLong -= entrada.freio * (V.forcaRe / 2);
        }
      }
      forcaLong -= Math.sign(velFrente) * V.resistenciaRolamento * roda.carga;

      // atrito estático: um carro solto em piso plano fica parado, não vai saindo sozinho
      const solto = entrada.acelerador <= 0 && entrada.freio <= 0 && !entrada.freioMao;
      if (solto && Math.abs(velFrente) < 0.6) {
        forcaLong -= velFrente * massaPorRoda / dt * 0.5;
      }

      const limiteLong = V.atritoLongitudinal * roda.carga;
      forcaLong = THREE.MathUtils.clamp(forcaLong, -limiteLong, limiteLong);

      aplicar(tmpV2.copy(frente).multiplyScalar(forcaLong).addScaledVector(lado, forcaLateral), rel);

      const alvoGiro = velFrente / V.raioRoda;
      const trava = entrada.freioMao && !roda.dianteira;
      roda.velAngular += ((trava ? 0 : alvoGiro) - roda.velAngular) * Math.min(1, 12 * dt);
      roda.giro += roda.velAngular * dt;
    }

    // --- aerodinâmica
    const v = this.vel.length();
    if (v > 0.01) forca.addScaledVector(this.vel, -v * V.arrastoAerodinamico);
    if (this.rodas.some((r) => r.noChao)) forca.addScaledVector(cima, -V.downforce * v);

    // --- integração
    this.vel.addScaledVector(forca, dt / V.massa);

    // torque no referencial local, dividido pela inércia
    const qInv = this.quat.clone().invert();
    const torqueLocal = torque.clone().applyQuaternion(qInv);
    const dOmegaLocal = new THREE.Vector3(
      torqueLocal.x / this.inercia.x,
      torqueLocal.y / this.inercia.y,
      torqueLocal.z / this.inercia.z,
    ).multiplyScalar(dt);
    this.velAng.add(dOmegaLocal.applyQuaternion(this.quat));
    this.velAng.multiplyScalar(1 - Math.min(1, 0.5 * dt));

    this.pos.addScaledVector(this.vel, dt);
    const dq = new THREE.Quaternion(
      this.velAng.x * dt * 0.5, this.velAng.y * dt * 0.5, this.velAng.z * dt * 0.5, 0,
    ).multiply(this.quat);
    this.quat.set(
      this.quat.x + dq.x, this.quat.y + dq.y, this.quat.z + dq.z, this.quat.w + dq.w,
    ).normalize();

    this.resolverColisoes(dt);
    if (this.pos.y < -20) this.reposicionar(0, 30);
  }

  // colisão do chassi: testa alguns pontos da caixa contra os obstáculos
  resolverColisoes(dt) {
    let correcao = null;
    for (const local of PONTOS_CHASSI) {
      const rel = local.clone().applyQuaternion(this.quat);
      const global = rel.clone().add(this.pos);
      const p = penetracao(global);
      if (!p) continue;
      if (!correcao || p.profundidade > correcao.p.profundidade) correcao = { p, rel };
    }
    if (!correcao) return;

    const { p, rel } = correcao;
    this.pos.addScaledVector(p.normal, Math.min(p.profundidade, 0.3));

    const velPonto = tmpV.copy(this.velAng).cross(rel).add(this.vel);
    const vn = velPonto.dot(p.normal);
    if (vn >= 0) return;

    const j = -vn * V.massa * 0.35;
    this.vel.addScaledVector(p.normal, j / V.massa);
    const t = rel.clone().cross(tmpV2.copy(p.normal).multiplyScalar(j)).applyQuaternion(this.quat.clone().invert());
    this.velAng.add(
      new THREE.Vector3(t.x / this.inercia.x, t.y / this.inercia.y, t.z / this.inercia.z)
        .applyQuaternion(this.quat).multiplyScalar(0.18),
    );
  }

  // ------------------------------------------------------------ rede
  estadoParaRede() {
    const p = this.pos, q = this.quat, lv = this.vel, av = this.velAng;
    const r3 = (n) => Math.round(n * 1000) / 1000;
    const r2 = (n) => Math.round(n * 100) / 100;
    return {
      p: [r3(p.x), r3(p.y), r3(p.z)],
      q: [r3(q.x), r3(q.y), r3(q.z), r3(q.w)],
      lv: [r2(lv.x), r2(lv.y), r2(lv.z)],     // para prever o movimento entre pacotes
      av: [r2(av.x), r2(av.y), r2(av.z)],
      s: this.rodas.map((r) => r2(r.compressao)),
      a: [r2(this.rodas[0].angulo), r2(this.rodas[1].angulo)],
      g: this.rodas.map((r) => Math.round(r.giro * 10) / 10),
      k: Math.round(this.velocidadeKmh),
    };
  }

  aplicarEstadoDaRede(e) {
    if (!e || !Array.isArray(e.p) || !Array.isArray(e.q)) return;
    const n3 = (a, i) => (Array.isArray(a) && Number.isFinite(+a[i]) ? +a[i] : 0);
    this.alvo = {
      pos: new THREE.Vector3(n3(e.p, 0), n3(e.p, 1), n3(e.p, 2)),
      quat: new THREE.Quaternion(n3(e.q, 0), n3(e.q, 1), n3(e.q, 2), n3(e.q, 3) || 1).normalize(),
      vel: new THREE.Vector3(n3(e.lv, 0), n3(e.lv, 1), n3(e.lv, 2)),
      velAng: new THREE.Vector3(n3(e.av, 0), n3(e.av, 1), n3(e.av, 2)),
      s: Array.isArray(e.s) ? e.s.map(Number) : [0, 0, 0, 0],
      a: Array.isArray(e.a) ? e.a.map(Number) : [0, 0],
      g: Array.isArray(e.g) ? e.g.map(Number) : [0, 0, 0, 0],
      k: +e.k || 0,
      t: (typeof performance !== "undefined" ? performance.now() : Date.now()),
    };
    if (!this.recebeuAlgo) {            // primeiro pacote: entra direto no lugar certo
      this.recebeuAlgo = true;
      this.pos.copy(this.alvo.pos);
      this.quat.copy(this.alvo.quat);
    }
  }

  /** Mostra o carro remoto onde ele provavelmente está AGORA, não onde estava quando
   *  o pacote saiu: projeta pela velocidade recebida e persegue esse alvo. */
  interpolar(dt) {
    const alvo = this.alvo;
    if (!alvo) return;
    const agora = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const avanco = Math.min(0.3, Math.max(0, (agora - alvo.t) / 1000));

    const previsto = tmpV.copy(alvo.pos).addScaledVector(alvo.vel, avanco);
    const k = 1 - Math.exp(-22 * dt);
    this.pos.lerp(previsto, k);

    let quatPrevisto = alvo.quat;
    const giro = alvo.velAng.length();
    if (giro > 1e-4) {
      quatPrevisto = tmpQ.setFromAxisAngle(tmpV2.copy(alvo.velAng).divideScalar(giro), giro * avanco)
        .multiply(alvo.quat);
    }
    this.quat.slerp(quatPrevisto, k);

    this.vel.copy(alvo.vel);
    this.velAng.copy(alvo.velAng);
    this.velocidadeKmh = alvo.k;
    this.rodas.forEach((r, i) => {
      r.compressao += ((alvo.s[i] ?? 0) - r.compressao) * k;
      r.noChao = (alvo.s[i] ?? 0) > 0.001;
      if (r.dianteira) r.angulo += ((alvo.a[i] ?? 0) - r.angulo) * k;
      r.giro = alvo.g[i] ?? r.giro;
    });
  }
}

// colisão simples entre carros (cada lado resolve localmente)
export function empurrarCarros(a, b) {
  const d = tmpV.copy(a.pos).sub(b.pos);
  d.y *= 0.5;
  const dist = d.length();
  const minimo = 2.4;
  if (dist > minimo || dist < 1e-4) return;
  const n = d.divideScalar(dist);
  const sobra = minimo - dist;
  a.pos.addScaledVector(n, sobra * 0.5);
  a.vel.addScaledVector(n, sobra * 6);
}

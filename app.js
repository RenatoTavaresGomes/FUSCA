// Montagem da cena, controles, rede e laço principal.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Carro, OBSTACULOS, empurrarCarros } from "./jogo.js";

const $ = (id) => document.getElementById(id);
const CORES = [0xe4572e, 0x2e86ab, 0x3bb273, 0xe0a200, 0x8e5bd6, 0x18a999];

// ---------------------------------------------------------------- cena
const renderer = new THREE.WebGLRenderer({ canvas: $("tela"), antialias: window.devicePixelRatio < 2 });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const cena = new THREE.Scene();
cena.background = new THREE.Color(0xf2f4f8);
cena.fog = new THREE.Fog(0xf2f4f8, 70, 190);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
camera.position.set(0, 5, 40);

cena.add(new THREE.HemisphereLight(0xffffff, 0xd8dde6, 1.5));
const sol = new THREE.DirectionalLight(0xffffff, 2.0);
sol.position.set(26, 40, 18);
sol.castShadow = true;
sol.shadow.mapSize.set(1024, 1024);
sol.shadow.camera.near = 1;
sol.shadow.camera.far = 140;
const S = 45;
Object.assign(sol.shadow.camera, { left: -S, right: S, top: S, bottom: -S });
sol.shadow.camera.updateProjectionMatrix();
sol.shadow.bias = -0.0006;
cena.add(sol);
cena.add(sol.target);

const matChao = new THREE.MeshLambertMaterial({ color: 0xf7f8fa });
const matObst = new THREE.MeshLambertMaterial({ color: 0xe2e5ea });
const geoCaixa = new THREE.BoxGeometry(1, 1, 1);
const geoCone = new THREE.CylinderGeometry(0.18, 0.45, 1.6, 12);

for (const o of OBSTACULOS) {
  const ehChao = o.nome === "chao";
  let malha;
  if (o.tipo === "cone") {
    malha = new THREE.Mesh(geoCone, matObst);
  } else {
    malha = new THREE.Mesh(geoCaixa, ehChao ? matChao : matObst);
    malha.scale.set(o.tam[0], o.tam[1], o.tam[2]);
  }
  malha.position.copy(o.centro);
  malha.quaternion.copy(o.quat);
  malha.receiveShadow = true;
  malha.castShadow = !ehChao && o.tam[1] > 0.25;
  cena.add(malha);
}

const marcas = new THREE.Group();
for (let z = 30; z > -128; z -= 10) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 3), new THREE.MeshBasicMaterial({ color: 0xd3d8e0 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.011, z);
  marcas.add(m);
}
cena.add(marcas);

// ---------------------------------------------------------------- modelos
const loader = new GLTFLoader();
const carregar = (url) => new Promise((ok, erro) => loader.load(url, (g) => ok(g.scene), undefined, erro));

// Hospedado (GitHub Pages) os modelos ficam ao lado da página; dentro do artifact
// do Claude eles são assets, servidos por /_blob/. Tenta o provável primeiro e
// cai para o outro, assim o mesmo código serve aos dois.
const DENTRO_DO_CLAUDE = typeof window.claude?.use === "function";
const ASSETS = {
  carroceria: "/_blob/4cd75c533d6ba63eefccf656acc569a5",
  roda: "/_blob/e68de39421d250928d522fdcc13d9359",
};
const ARQUIVOS = { carroceria: "FuscaCarroceria.glb", roda: "FuscaRoda.glb" };
const CAMINHOS = window.CAMINHOS_FUSCA || (DENTRO_DO_CLAUDE
  ? { carroceria: [ASSETS.carroceria, ARQUIVOS.carroceria], roda: [ASSETS.roda, ARQUIVOS.roda] }
  : { carroceria: [ARQUIVOS.carroceria, ASSETS.carroceria], roda: [ARQUIVOS.roda, ASSETS.roda] });

async function carregarAlgum(opcoes) {
  const lista = Array.isArray(opcoes) ? opcoes : [opcoes];
  let ultimo;
  for (const url of lista) {
    try { return await carregar(url); } catch (e) { ultimo = e; }
  }
  throw ultimo || new Error("sem caminho para o modelo");
}

let moldeCarroceria = null;
let moldeRoda = null;

function tingir(objeto, cor) {
  objeto.traverse((n) => {
    if (!n.isMesh) return;
    n.castShadow = true;
    n.receiveShadow = true;
    n.material = n.material.clone();
    if (n.material.color && !n.material.map) n.material.color.setHex(cor);
    if (n.material.emissive) n.material.emissive.setHex(0x000000);
  });
}

function montarVisualCarro(cor) {
  const raiz = new THREE.Group();

  const corpo = moldeCarroceria.clone(true);
  tingir(corpo, cor);
  corpo.position.set(0, -0.42, 0);   // o modelo tem origem no chão; o corpo rígido, no centro de massa
  raiz.add(corpo);

  const rodas = [];
  for (let i = 0; i < 4; i++) {
    const ancora = new THREE.Group();
    const amortecedor = new THREE.Group();
    const direcao = new THREE.Group();
    const eixo = new THREE.Group();
    const pneu = moldeRoda.clone(true);
    tingir(pneu, 0x2b2b2b);
    if (i % 2 === 1) pneu.rotation.y = Math.PI;
    eixo.add(pneu);
    direcao.add(eixo);
    amortecedor.add(direcao);
    ancora.add(amortecedor);
    raiz.add(ancora);
    rodas.push({ ancora, amortecedor, direcao, eixo });
  }

  const marcador = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 10),
    new THREE.MeshBasicMaterial({ color: cor }),
  );
  marcador.position.set(0, 1.6, 0);
  raiz.add(marcador);

  cena.add(raiz);
  return { raiz, rodas, marcador };
}

function atualizarVisual(carro) {
  const v = carro.visual;
  if (!v) return;
  v.raiz.position.copy(carro.pos);
  v.raiz.quaternion.copy(carro.quat);
  carro.rodas.forEach((r, i) => {
    const vr = v.rodas[i];
    vr.ancora.position.copy(r.ancora);
    vr.amortecedor.position.y = r.compressao - 0.25;
    vr.direcao.rotation.y = r.angulo;
    vr.eixo.rotation.x = r.giro;
  });
}

// ---------------------------------------------------------------- controles
const teclas = new Set();
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  teclas.add(e.code);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
});
addEventListener("keyup", (e) => teclas.delete(e.code));
addEventListener("blur", () => teclas.clear());

const toque = { direcao: 0, acelerar: false, frear: false };

function ligarBotao(elemento, aoMudar) {
  const liga = (e) => { e.preventDefault(); elemento.classList.add("apertado"); aoMudar(true); };
  const desliga = (e) => { e.preventDefault(); elemento.classList.remove("apertado"); aoMudar(false); };
  elemento.addEventListener("pointerdown", liga);
  elemento.addEventListener("pointerup", desliga);
  elemento.addEventListener("pointercancel", desliga);
  elemento.addEventListener("pointerleave", desliga);
}

function ligarVolante(elemento) {
  let ativo = null;
  const mover = (e) => {
    if (ativo !== null && e.pointerId !== ativo) return;
    const r = elemento.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * 2 - 1;
    toque.direcao = THREE.MathUtils.clamp(x * 1.25, -1, 1);
    $("marcaVolante").style.left = `${(toque.direcao / 2 + 0.5) * 100}%`;
  };
  elemento.addEventListener("pointerdown", (e) => {
    e.preventDefault(); ativo = e.pointerId; elemento.setPointerCapture(e.pointerId); mover(e);
  });
  elemento.addEventListener("pointermove", (e) => { if (ativo !== null) { e.preventDefault(); mover(e); } });
  const soltar = (e) => {
    if (ativo !== e.pointerId) return;
    ativo = null; toque.direcao = 0; $("marcaVolante").style.left = "50%";
  };
  elemento.addEventListener("pointerup", soltar);
  elemento.addEventListener("pointercancel", soltar);
}

function lerGamepad() {
  if (!navigator.getGamepads) return null;
  let g = null;
  try { g = [...navigator.getGamepads()].find((p) => p && p.connected); } catch { return null; }
  if (!g) return null;
  const zona = (v) => (Math.abs(v) < 0.15 ? 0 : v);
  const bot = (i) => (g.buttons[i] ? g.buttons[i].value : 0);
  return {
    direcao: zona(g.axes[0] ?? 0),
    acelerador: Math.max(bot(7), bot(0)),
    freio: bot(6),
    freioMao: bot(1) > 0.5,
    reset: bot(3) > 0.5,
  };
}

function lerEntrada() {
  let direcao = 0, acelerador = 0, freio = 0, freioMao = false, reset = false;
  if (teclas.has("KeyA") || teclas.has("ArrowLeft")) direcao -= 1;
  if (teclas.has("KeyD") || teclas.has("ArrowRight")) direcao += 1;
  if (teclas.has("KeyW") || teclas.has("ArrowUp")) acelerador = 1;
  if (teclas.has("KeyS") || teclas.has("ArrowDown")) freio = 1;
  if (teclas.has("Space")) freioMao = true;
  if (teclas.has("KeyR")) reset = true;

  if (toque.direcao !== 0) direcao = toque.direcao;
  if (toque.acelerar) acelerador = 1;
  if (toque.frear) freio = 1;

  const g = lerGamepad();
  if (g) {
    if (Math.abs(g.direcao) > Math.abs(direcao)) direcao = g.direcao;
    acelerador = Math.max(acelerador, g.acelerador);
    freio = Math.max(freio, g.freio);
    freioMao = freioMao || g.freioMao;
    reset = reset || g.reset;
  }
  return { direcao: THREE.MathUtils.clamp(direcao, -1, 1), acelerador, freio, freioMao, reset };
}

// ---------------------------------------------------------------- rede
const estado = { rede: null, emPartida: false, apelido: "", carros: new Map() };

function corDoId(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return CORES[1 + (h % (CORES.length - 1))];   // a cor 0 fica para o carro local
}

function textoSeguro(valor, limite = 18) {
  if (typeof valor !== "string") return "";
  return valor.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, limite);
}

// chamado todo quadro: os carros remotos precisam do estado mais recente
function sincronizarCarros() {
  if (!estado.rede) return;
  const vistos = new Set();
  for (const j of estado.rede.jogadores()) {
    if (!j || typeof j.id !== "string") continue;
    vistos.add(j.id);
    let carro = estado.carros.get(j.id);
    if (!carro) {
      carro = new Carro(corDoId(j.id));
      carro.visual = montarVisualCarro(carro.cor);
      estado.carros.set(j.id, carro);
      desenharPainel();
    }
    carro.nome = textoSeguro(j.nome) || "Jogador";
    carro.ehAnfitriao = !!j.ehAnfitriao;
    carro.ping = typeof j.ping === "number" ? j.ping : null;
    carro.aplicarEstadoDaRede(j.carro);
  }
  for (const [id, carro] of estado.carros) {
    if (vistos.has(id)) continue;
    cena.remove(carro.visual.raiz);
    estado.carros.delete(id);
    removerTelinha(id);
    desenharPainel();
  }
}

function desenharPainel() {
  const lista = $("listaJogadores");
  lista.textContent = "";

  const linha = (nome, cor, marca, eu, ping) => {
    const li = document.createElement("li");
    const bolinha = document.createElement("span");
    bolinha.className = "bolinha";
    bolinha.style.background = `#${cor.toString(16).padStart(6, "0")}`;
    li.appendChild(bolinha);
    li.appendChild(document.createTextNode(nome + (eu ? " (você)" : "")));
    if (typeof ping === "number") {
      const p = document.createElement("span");
      p.className = "ping";
      p.textContent = `${Math.round(ping)} ms`;
      li.appendChild(p);
    }
    if (marca) {
      const tag = document.createElement("em");
      tag.textContent = marca;
      li.appendChild(tag);
    }
    lista.appendChild(li);
  };

  const souAnfitriao = !!estado.rede?.souAnfitriao();
  if (estado.emPartida) linha(estado.apelido || "Você", CORES[0], souAnfitriao ? "anfitrião" : "", true, estado.rede?.meuPing?.());
  for (const [, carro] of estado.carros) linha(carro.nome || "Jogador", carro.cor, carro.ehAnfitriao ? "anfitrião" : "", false, carro.ping);

  if (!lista.childElementCount) {
    const li = document.createElement("li");
    li.className = "vazio";
    li.textContent = estado.emPartida ? "esperando o outro jogador" : "jogando sozinho";
    lista.appendChild(li);
  }

  $("btnLargada").classList.toggle("escondido", !souAnfitriao);
  $("estadoRede").textContent = estado.rede ? estado.rede.status() : "sem rede neste navegador";
  $("estadoRede").className = estado.rede?.conectado() ? "ok" : "";

  const cod = estado.rede?.codigo?.() || "";
  $("codigoSala").classList.toggle("escondido", !(souAnfitriao && cod));
  $("codigoSala").textContent = cod ? `código: ${cod}` : "";

  const comMidia = !!estado.rede?.temMidia && estado.emPartida;
  $("controlesMidia").classList.toggle("escondido", !comMidia);
  $("avisoSemMidia").classList.toggle("escondido", !estado.emPartida || comMidia);
}

function largar(avisar) {
  const ids = [...estado.carros.keys()].sort();
  const indice = estado.rede?.souAnfitriao() ? 0 : 1 + ids.length;
  meuCarro.reposicionar(-3 + (indice % 4) * 2.5, 30);
  if (avisar) estado.rede?.emitirLargada();
}

// --------------------------------------------------------- vídeo/áudio
const telinhas = new Map();   // id -> elemento <video>

function telinhaDe(id, rotulo) {
  let v = telinhas.get(id);
  if (v) return v;
  v = document.createElement("video");
  v.autoplay = true; v.playsInline = true; v.muted = id === "eu";
  v.className = "telinha";
  const envolt = document.createElement("div");
  envolt.className = "telinhaEnvolt";
  const tag = document.createElement("b");
  tag.textContent = rotulo;
  envolt.append(v, tag);
  $("chamadas").appendChild(envolt);
  v._envolt = envolt;
  telinhas.set(id, v);
  return v;
}

function removerTelinha(id) {
  const v = telinhas.get(id);
  if (!v) return;
  v._envolt.remove();
  telinhas.delete(id);
}

function tocar(v) {
  const p = v.play?.();
  if (p && p.catch) p.catch(() => {
    // navegador bloqueou o som sem um toque na tela: o próximo toque libera
    const liberar = () => { v.play().catch(() => {}); removeEventListener("pointerdown", liberar); };
    addEventListener("pointerdown", liberar);
  });
}

function aoStreamRemoto(id, stream) {
  if (!stream) { removerTelinha(id); return; }
  const nome = estado.rede?.nomeDoId?.(id) || estado.carros.get(id)?.nome || "Jogador";
  const v = telinhaDe(id, nome);
  v._envolt.querySelector("b").textContent = nome;
  v.srcObject = stream;
  tocar(v);
}

let micLigado = false, camLigada = false;

async function alternarMic() {
  if (!estado.rede?.temMidia) return;
  const ok = await estado.rede.ligarMic(!micLigado);
  if (ok) micLigado = !micLigado;
  $("btnMic").classList.toggle("ativo", micLigado);
  $("btnMic").textContent = micLigado ? "Microfone ligado" : "Ligar microfone";
  atualizarTelinhaLocal();
}

async function alternarCam() {
  if (!estado.rede?.temMidia) return;
  const ok = await estado.rede.ligarCam(!camLigada);
  if (ok) camLigada = !camLigada;
  $("btnCam").classList.toggle("ativo", camLigada);
  $("btnCam").textContent = camLigada ? "Câmera ligada" : "Ligar câmera";
  atualizarTelinhaLocal();
}

function atualizarTelinhaLocal() {
  const stream = estado.rede?.streamLocal?.();
  if (stream && (micLigado || camLigada)) {
    const v = telinhaDe("eu", "você");
    if (v.srcObject !== stream) { v.srcObject = stream; tocar(v); }
  } else {
    removerTelinha("eu");
  }
}

async function montarRede() {
  const temClaude = typeof window.claude?.use === "function";
  try {
    const modulo = temClaude ? await import("./rede-room.js") : await import("./rede-peer.js");
    estado.rede = await modulo.criarRede({
      aoMudarJogadores: desenharPainel,
      aoLargada: () => largar(false),
      aoErro: () => desenharPainel(),
      aoStreamRemoto,
    });
  } catch (e) {
    estado.rede = null;
  }
  $("campoCodigo").classList.toggle("escondido", !estado.rede?.precisaCodigo);
  $("dicaCodigo").classList.toggle("escondido", !estado.rede?.precisaCodigo);
  desenharPainel();
}

// ---------------------------------------------------------------- HUD
const barras = ["DE", "DD", "TE", "TD"].map((rotulo) => {
  const div = document.createElement("div");
  div.className = "barra";
  const preenchimento = document.createElement("i");
  div.appendChild(preenchimento);
  const txt = document.createElement("b");
  txt.textContent = rotulo;
  div.appendChild(txt);
  $("suspensao").appendChild(div);
  return { div, preenchimento };
});

function atualizarHud() {
  $("velocidade").textContent = Math.abs(Math.round(meuCarro.velocidadeKmh));
  $("marcha").textContent = meuCarro.velocidadeKmh < -1 ? "RÉ" : "D";
  meuCarro.rodas.forEach((r, i) => {
    const pct = THREE.MathUtils.clamp(r.compressao / 0.25, 0, 1) * 100;
    barras[i].preenchimento.style.width = `${pct}%`;
    barras[i].div.classList.toggle("noar", !r.noChao);
  });
}

// ---------------------------------------------------------------- laço
const meuCarro = new Carro(CORES[0]);
meuCarro.local = true;

function enquadrarCamera(dt) {
  const frente = new THREE.Vector3(0, 0, -1).applyQuaternion(meuCarro.quat);
  frente.y = 0;
  if (frente.lengthSq() < 1e-4) frente.set(0, 0, -1);
  frente.normalize();

  const alvo = meuCarro.pos.clone().addScaledVector(frente, -7.5).add(new THREE.Vector3(0, 3.2, 0));
  camera.position.lerp(alvo, Math.min(1, dt * 4));
  camera.lookAt(meuCarro.pos.x, meuCarro.pos.y + 0.8, meuCarro.pos.z);

  sol.position.copy(meuCarro.pos).add(new THREE.Vector3(26, 40, 18));
  sol.target.position.copy(meuCarro.pos);
}

function redimensionar() {
  const l = window.innerWidth, a = window.innerHeight;
  renderer.setSize(l, a, false);
  camera.aspect = l / a;
  camera.updateProjectionMatrix();
}
addEventListener("resize", redimensionar);

let acumulador = 0;
let anterior = performance.now();

function laco(agora) {
  requestAnimationFrame(laco);
  const dt = Math.min(0.05, (agora - anterior) / 1000);
  anterior = agora;

  const entrada = lerEntrada();
  if (entrada.reset) meuCarro.endireitar();

  acumulador += dt;
  let passos = 0;
  while (acumulador >= 1 / 60 && passos < 5) {
    meuCarro.passo(1 / 60, entrada);
    acumulador -= 1 / 60;
    passos++;
  }

  if (estado.rede && estado.emPartida) estado.rede.enviarEstado(meuCarro.estadoParaRede());
  sincronizarCarros();

  for (const carro of estado.carros.values()) {
    carro.interpolar(dt);
    empurrarCarros(meuCarro, carro);
    atualizarVisual(carro);
  }
  atualizarVisual(meuCarro);

  enquadrarCamera(dt);
  atualizarHud();
  renderer.render(cena, camera);
}

// ---------------------------------------------------------------- partida
function entrarNaPartida(papel) {
  estado.apelido = textoSeguro($("campoApelido").value) || (papel === "anfitriao" ? "Anfitrião" : "Convidado");
  try { localStorage.setItem("fusca.apelido", estado.apelido); } catch {}

  if (!estado.rede) { $("menu").classList.add("escondido"); desenharPainel(); return; }

  const codigo = textoSeguro($("campoCodigo").value, 8);
  if (papel === "anfitriao") estado.rede.abrirPartida(estado.apelido);
  else estado.rede.entrarPartida(estado.apelido, codigo);

  estado.emPartida = true;
  $("menu").classList.add("escondido");
  desenharPainel();
}

async function iniciar() {
  try {
    const [carroceria, roda] = await Promise.all([
      carregarAlgum(CAMINHOS.carroceria),
      carregarAlgum(CAMINHOS.roda),
    ]);
    moldeCarroceria = carroceria;
    moldeRoda = roda;
  } catch (e) {
    $("carregando").textContent = "";
    const t = document.createElement("b");
    t.textContent = "Não consegui carregar o modelo 3D do Fusca";
    const p = document.createElement("div");
    p.textContent = String(e?.message || e || "").slice(0, 200);
    $("carregando").append(t, p);
    return;
  }

  meuCarro.visual = montarVisualCarro(meuCarro.cor);
  meuCarro.reposicionar(0, 30);
  redimensionar();

  try { $("campoApelido").value = localStorage.getItem("fusca.apelido") || ""; } catch {}

  $("carregando").classList.add("escondido");
  $("menu").classList.remove("escondido");

  ligarVolante($("volante"));
  ligarBotao($("btnAcelerar"), (v) => (toque.acelerar = v));
  ligarBotao($("btnFrear"), (v) => (toque.frear = v));
  $("btnEndireitar").addEventListener("click", () => meuCarro.endireitar());

  $("btnHospedar").addEventListener("click", () => entrarNaPartida("anfitriao"));
  $("btnEntrar").addEventListener("click", () => entrarNaPartida("convidado"));
  $("btnSozinho").addEventListener("click", () => {
    estado.emPartida = false;
    $("menu").classList.add("escondido");
    desenharPainel();
  });
  $("btnLargada").addEventListener("click", () => largar(true));
  $("abrirMenu").addEventListener("click", () => $("menu").classList.remove("escondido"));
  $("btnMic").addEventListener("click", alternarMic);
  $("btnCam").addEventListener("click", alternarCam);

  desenharPainel();
  requestAnimationFrame(laco);
  montarRede();
  setInterval(() => { if (estado.emPartida) desenharPainel(); }, 1000);
}

iniciar();

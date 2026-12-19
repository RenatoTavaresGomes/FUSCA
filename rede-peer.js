// Transporte para hospedar o jogo em qualquer lugar (GitHub Pages, por exemplo):
// WebRTC ponto a ponto com PeerJS. Quem abre a sala É o servidor — recebe o
// estado de cada convidado e retransmite para os outros. O servidor de
// sinalização público só serve para os dois se acharem; os dados vão diretos.

const PEERJS = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";
const PREFIXO = "fuscabaja-";
const ENVIO_HZ = 30;

function carregarPeerJS() {
  if (window.Peer) return Promise.resolve();
  return new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = PEERJS;
    s.onload = ok;
    s.onerror = () => erro(new Error("não consegui carregar o PeerJS"));
    document.head.appendChild(s);
  });
}

function codigoNovo() {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // sem I, O, 0, 1
  let c = "";
  for (let i = 0; i < 5; i++) c += letras[Math.floor(Math.random() * letras.length)];
  return c;
}

const limpar = (t, n = 18) => (typeof t === "string" ? t.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n) : "");

export async function criarRede({ aoMudarJogadores, aoLargada, aoErro }) {
  await carregarPeerJS();

  let peer = null;
  let papel = null;
  let nome = "";
  let codigo = "";
  let conectado = false;
  let ultimoEstado = null;
  let mensagem = "";

  // anfitrião: id da conexão -> {conn, nome, carro, visto}
  const clientes = new Map();
  // convidado: o que o anfitrião mandou da última vez
  let doAnfitriao = [];
  let conexaoAnfitriao = null;

  function novoPeer(id) {
    return new Promise((ok, erro) => {
      const p = new window.Peer(id, { debug: 0 });
      p.on("open", () => ok(p));
      p.on("error", (e) => erro(e));
    });
  }

  function receber(dados, idRemetente) {
    if (!dados || typeof dados !== "object") return;
    if (dados.t === "e" && papel === "anfitriao") {
      const c = clientes.get(idRemetente);
      if (c) { c.nome = limpar(dados.nome); c.carro = dados.carro; c.visto = Date.now(); }
    } else if (dados.t === "m" && papel === "convidado") {
      doAnfitriao = Array.isArray(dados.j) ? dados.j : [];
      aoMudarJogadores();
    } else if (dados.t === "largada") {
      aoLargada();
    }
  }

  function ligarConexao(conn) {
    conn.on("data", (d) => receber(d, conn.peer));
    conn.on("close", () => { clientes.delete(conn.peer); aoMudarJogadores(); });
    conn.on("error", () => { clientes.delete(conn.peer); aoMudarJogadores(); });
  }

  async function abrir(apelido) {
    nome = limpar(apelido);
    papel = "anfitriao";
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      codigo = codigoNovo();
      try {
        peer = await novoPeer(PREFIXO + codigo);
        break;
      } catch (e) {
        if (e?.type !== "unavailable-id" || tentativa === 3) { mensagem = "não consegui abrir a sala"; aoErro?.(e); return; }
      }
    }
    conectado = true;
    mensagem = "";
    peer.on("connection", (conn) => {
      conn.on("open", () => {
        clientes.set(conn.peer, { conn, nome: "", carro: null, visto: Date.now() });
        aoMudarJogadores();
      });
      ligarConexao(conn);
    });
    peer.on("disconnected", () => { conectado = false; peer.reconnect(); aoMudarJogadores(); });
    peer.on("error", (e) => { mensagem = String(e?.type || "erro"); aoMudarJogadores(); });
    aoMudarJogadores();
  }

  async function entrar(apelido, cod) {
    nome = limpar(apelido);
    papel = "convidado";
    codigo = limpar(cod, 8).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!codigo) { mensagem = "digite o código da sala"; aoMudarJogadores(); return; }
    try {
      peer = await novoPeer(undefined);
    } catch (e) {
      mensagem = "não consegui conectar"; aoErro?.(e); aoMudarJogadores(); return;
    }
    const conn = peer.connect(PREFIXO + codigo, { reliable: false, serialization: "json" });
    conexaoAnfitriao = conn;
    conn.on("open", () => { conectado = true; mensagem = ""; aoMudarJogadores(); });
    conn.on("close", () => { conectado = false; mensagem = "a sala fechou"; aoMudarJogadores(); });
    conn.on("error", () => { conectado = false; mensagem = "sala não encontrada"; aoMudarJogadores(); });
    ligarConexao(conn);
    peer.on("error", (e) => {
      mensagem = e?.type === "peer-unavailable" ? "sala não encontrada" : String(e?.type || "erro");
      conectado = false;
      aoMudarJogadores();
    });
    setTimeout(() => { if (!conectado) { mensagem = "sala não encontrada"; aoMudarJogadores(); } }, 8000);
  }

  // o anfitrião repassa, para cada convidado, o seu carro e o dos outros
  let ultimoEnvio = 0;
  function bombear() {
    const agora = Date.now();
    if (agora - ultimoEnvio < 1000 / ENVIO_HZ) return;
    ultimoEnvio = agora;

    if (papel === "anfitriao") {
      for (const [id, c] of clientes) {
        if (agora - c.visto > 10000) { clientes.delete(id); aoMudarJogadores(); continue; }
        if (!c.conn.open) continue;
        const j = [{ id: "anfitriao", nome, anfitriao: true, carro: ultimoEstado }];
        for (const [outroId, o] of clientes) {
          if (outroId === id || !o.carro) continue;
          j.push({ id: outroId, nome: o.nome, anfitriao: false, carro: o.carro });
        }
        try { c.conn.send({ t: "m", j }); } catch {}
      }
    } else if (papel === "convidado" && conexaoAnfitriao?.open) {
      try { conexaoAnfitriao.send({ t: "e", nome, carro: ultimoEstado }); } catch {}
    }
  }

  return {
    tipo: "peer",
    precisaCodigo: true,
    codigo: () => codigo,
    conectado: () => conectado,
    souAnfitriao: () => papel === "anfitriao",
    temAnfitriao: () => papel === "anfitriao" || conectado,

    abrirPartida: abrir,
    entrarPartida: entrar,

    enviarEstado(estado) { ultimoEstado = estado; bombear(); },

    emitirLargada() {
      if (papel !== "anfitriao") return;
      for (const [, c] of clientes) { if (c.conn.open) { try { c.conn.send({ t: "largada" }); } catch {} } }
    },

    jogadores() {
      if (papel === "anfitriao") {
        return [...clientes.entries()]
          .filter(([, c]) => c.carro)
          .map(([id, c]) => ({ id, nome: c.nome, ehAnfitriao: false, carro: c.carro }));
      }
      return doAnfitriao
        .filter((j) => j && j.carro)
        .map((j) => ({ id: String(j.id), nome: limpar(j.nome), ehAnfitriao: !!j.anfitriao, carro: j.carro }));
    },

    status() {
      if (mensagem) return mensagem;
      if (!papel) return "fora de uma sala";
      if (!conectado) return "conectando…";
      return papel === "anfitriao" ? `sala ${codigo} aberta` : `na sala ${codigo}`;
    },
  };
}

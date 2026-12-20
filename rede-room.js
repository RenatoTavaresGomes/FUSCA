// Transporte usado DENTRO do artifact do Claude: a capability "room".
// O estado de cada carro viaja no canal de presença, que a plataforma
// envia coalescido ~30 vezes por segundo.
//
// Quem é "o anfitrião" aqui não é um papel fixo: é sempre quem tem o menor id
// de peer entre os presentes. Se essa pessoa sair, a presença dela some da
// lista e, no instante seguinte, outra já vira o anfitrião sozinha — sem
// precisar reconectar nada. Ping é medido com um evento próprio (ida e volta).
//
// Áudio/vídeo (webcam) não dá para fazer por aqui: a capability "room" só
// carrega presença e eventos, não mídia. Isso só existe na versão hospedada
// (GitHub + rede-peer.js).

export async function criarRede({ aoMudarJogadores, aoLargada }) {
  let room = null;
  try { room = await window.claude?.use?.("room"); } catch { room = null; }
  if (!room) return null;

  let papel = null;
  let nome = "";
  let meuPeer = null;
  let anfitriao = null;
  let conectado = false;
  let ultimoEstado = null;
  const pings = new Map();   // id de peer -> ms

  room.onConnection((ok) => { conectado = ok; aoMudarJogadores(); });
  room.onPeers(() => { recalcular(); aoMudarJogadores(); });
  room.on("largada", (msg) => {
    if (msg.isMe && msg.sameTab) return;
    if (!anfitriao || msg.peer !== anfitriao) return;   // só vale a do anfitrião
    aoLargada();
  });
  room.on("ping", (msg) => {
    if (msg.isMe && msg.sameTab) return;
    if (msg.data?.alvo && msg.data.alvo !== meuPeer) return;
    room.emit("pong", { alvo: msg.peer, ts: msg.data?.ts }).catch(() => {});
  });
  room.on("pong", (msg) => {
    if (msg.isMe && msg.sameTab) return;
    if (msg.data?.alvo !== meuPeer || typeof msg.data?.ts !== "number") return;
    pings.set(msg.peer, Date.now() - msg.data.ts);
  });

  function recalcular() {
    anfitriao = null;
    for (const p of room.peers()) {
      if (p.kind !== "viewer") continue;
      if (p.isMe && p.sameTab) meuPeer = p.peer;
      if (!anfitriao || p.peer < anfitriao) anfitriao = p.peer;   // o de menor id é sempre o anfitrião
    }
  }

  let ultimoEnvio = 0;
  function publicar(forcar) {
    if (!papel) return;
    const agora = Date.now();
    if (!forcar && agora - ultimoEnvio < 33) return;   // ~30 Hz, o ritmo em que a plataforma envia
    ultimoEnvio = agora;
    room.presence({ papel, nome, carro: ultimoEstado }).catch(() => {});
  }

  let ultimoPing = 0;
  function sondarPings() {
    const agora = Date.now();
    if (agora - ultimoPing < 1500) return;
    ultimoPing = agora;
    for (const p of room.peers()) {
      if (p.kind !== "viewer" || (p.isMe && p.sameTab)) continue;
      room.emit("ping", { alvo: p.peer, ts: agora }).catch(() => {});
    }
  }

  return {
    tipo: "room",
    precisaCodigo: false,
    temMidia: false,
    codigo: () => "",
    conectado: () => conectado,
    souAnfitriao: () => meuPeer !== null && meuPeer === anfitriao,
    temAnfitriao: () => anfitriao !== null,

    abrirPartida(apelido) { papel = "anfitriao"; nome = apelido; publicar(true); recalcular(); },
    entrarPartida(apelido) { papel = "convidado"; nome = apelido; publicar(true); recalcular(); },

    enviarEstado(estado) { ultimoEstado = estado; publicar(); sondarPings(); },
    emitirLargada() { room.emit("largada", { t: Date.now() }).catch(() => {}); },

    jogadores() {
      const lista = [];
      for (const p of room.peers()) {
        if (p.kind !== "viewer" || !p.presence?.papel) continue;
        if (p.isMe && p.sameTab) continue;      // eu sou desenhado à parte
        lista.push({
          id: p.peer,
          nome: p.presence.nome,
          ehAnfitriao: p.peer === anfitriao,
          carro: p.presence.carro,
          ping: pings.get(p.peer) ?? null,
        });
      }
      return lista;
    },

    meuPing: () => null,   // sem servidor central aqui: não há "ping ao servidor", só ping a cada jogador

    status() {
      if (!conectado) return "conectando…";
      return anfitriao ? "conectado" : "conectado (ninguém anfitriando)";
    },
  };
}

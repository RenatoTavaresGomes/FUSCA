// Transporte para hospedar o jogo em qualquer lugar (GitHub Pages, por exemplo):
// WebRTC ponto a ponto com PeerJS. Quem abre a sala É o servidor — recebe o
// estado de cada convidado e retransmite para os outros. O servidor de
// sinalização público só serve para os dois se acharem; os dados vão diretos.
//
// Também mede o ping de cada conexão, troca áudio/vídeo (webcam) direto entre
// todo mundo que estiver na sala, e faz o servidor trocar de dono sozinho se
// quem estava hospedando cair: o participante de menor id assume na hora.

const PEERJS = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";
const PREFIXO = "fuscabaja-";
const ENVIO_HZ = 30;
const PING_MS = 1500;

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
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export async function criarRede({ aoMudarJogadores, aoLargada, aoErro, aoStreamRemoto }) {
  await carregarPeerJS();

  let peer = null;
  let papel = null;
  let nome = "";
  let codigo = "";
  let conectado = false;
  let ultimoEstado = null;
  let mensagem = "";
  let trocandoServidor = false;
  let destruido = false;

  // anfitrião: id da conexão -> {conn, nome, carro, visto, ping}
  const clientes = new Map();
  // convidado: o que o anfitrião mandou da última vez
  let doAnfitriao = [];
  let conexaoAnfitriao = null;
  let meuPingAoAnfitriao = null;

  // ids reais de todo mundo conhecido na sala (para eleger novo anfitrião e para chamar em áudio/vídeo)
  const participantes = new Set();

  // --------------------------------------------------------- áudio/vídeo
  // Cada direção é uma chamada própria: quem tem mic/câmera ligado LIGA para
  // todo mundo levando o seu stream; quem recebe atende sem mandar nada.
  // Assim ninguém depende de renegociar uma chamada que já existe.
  let meuStream = null;               // MediaStream local (mic/câmera)
  const saindo = new Map();           // id real -> MediaConnection que eu fiz (leva o meu stream)
  const chegando = new Map();         // id real -> MediaConnection que recebi (traz o stream do outro)
  const streamsRemotos = new Map();   // id real -> MediaStream
  const ultimaTentativa = new Map();  // id real -> ms

  const temFaixas = () => !!meuStream && meuStream.getTracks().some((t) => t.readyState === "live");

  function chamarTodosConhecidos() {
    if (!peer || peer.destroyed || !temFaixas()) return;
    const agora = Date.now();
    for (const id of participantes) {
      if (!id || id === meuId() || saindo.has(id)) continue;
      if (agora - (ultimaTentativa.get(id) || 0) < 4000) continue;
      ultimaTentativa.set(id, agora);
      let chamada;
      try { chamada = peer.call(id, meuStream); } catch { continue; }
      if (!chamada) continue;
      saindo.set(id, chamada);
      const fim = () => { if (saindo.get(id) === chamada) saindo.delete(id); };
      chamada.on("close", fim);
      chamada.on("error", fim);
    }
  }

  // stream mudou (faixa nova): derruba as chamadas que eu fiz e liga de novo com tudo
  function religarTodos() {
    for (const [, c] of saindo) { try { c.close(); } catch {} }
    saindo.clear();
    ultimaTentativa.clear();
    chamarTodosConhecidos();
  }

  function receberChamada(chamada) {
    const id = chamada.peer;
    const antiga = chegando.get(id);
    if (antiga && antiga !== chamada) { try { antiga.close(); } catch {} }
    chegando.set(id, chamada);
    chamada.answer();   // só recebo nesta chamada; o meu stream vai na que EU faço
    chamada.on("stream", (s) => { streamsRemotos.set(id, s); aoStreamRemoto?.(id, s); });
    const fim = () => {
      if (chegando.get(id) !== chamada) return;
      chegando.delete(id); streamsRemotos.delete(id); aoStreamRemoto?.(id, null);
    };
    chamada.on("close", fim);
    chamada.on("error", fim);
    // se eu também tenho mic/câmera, garanto a volta
    chamarTodosConhecidos();
  }

  async function pegarFaixa(tipo) {
    const pedido = tipo === "audio"
      ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
      : { video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 20 }, facingMode: "user" } };
    const novo = await navigator.mediaDevices.getUserMedia(pedido);
    const faixas = tipo === "audio" ? novo.getAudioTracks() : novo.getVideoTracks();
    if (!meuStream) meuStream = new MediaStream();
    faixas.forEach((t) => meuStream.addTrack(t));
    // um stream novo (objeto novo) para a telinha local e para as chamadas
    meuStream = new MediaStream(meuStream.getTracks());
    religarTodos();
  }

  function meuId() { return peer?.id || ""; }

  // ------------------------------------------------------------- ligação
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
      participantes.clear();
      for (const j of doAnfitriao) { if (j?.idReal) participantes.add(j.idReal); else if (j?.id && j.id !== "anfitriao") participantes.add(j.id); }
      participantes.add(PREFIXO + codigo);
      participantes.add(meuId());
      aoMudarJogadores();
      chamarTodosConhecidos();
    } else if (dados.t === "largada") {
      aoLargada();
    } else if (dados.t === "ping") {
      enviarPara(idRemetente, { t: "pong", ts: dados.ts });
    } else if (dados.t === "pong") {
      const latencia = Date.now() - dados.ts;
      if (papel === "anfitriao") { const c = clientes.get(idRemetente); if (c) c.ping = latencia; }
      else meuPingAoAnfitriao = latencia;
    }
  }

  function enviarPara(idRemetente, msg) {
    if (papel === "anfitriao") { const c = clientes.get(idRemetente); if (c?.conn?.open) try { c.conn.send(msg); } catch {} }
    else if (conexaoAnfitriao?.open) try { conexaoAnfitriao.send(msg); } catch {}
  }

  function ligarConexao(conn, aoFechar) {
    conn.on("data", (d) => receber(d, conn.peer));
    conn.on("close", () => aoFechar?.());
    conn.on("error", () => aoFechar?.());
  }

  function ligarPeerParaChamadas() {
    peer.on("call", receberChamada);
  }

  async function abrir(apelido, recuperando) {
    nome = limpar(apelido);
    papel = "anfitriao";
    if (!recuperando) codigo = codigoNovo();
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      try {
        peer = await novoPeer(PREFIXO + codigo);
        break;
      } catch (e) {
        if (e?.type !== "unavailable-id" || tentativa === 5) {
          mensagem = recuperando ? "não consegui assumir o servidor" : "não consegui abrir a sala";
          aoErro?.(e);
          return false;
        }
        await espera(800);   // o antigo servidor pode ainda não ter liberado o id
      }
    }
    conectado = true;
    trocandoServidor = false;
    mensagem = "";
    clientes.clear();
    participantes.add(PREFIXO + codigo);
    peer.on("connection", (conn) => {
      conn.on("open", () => {
        clientes.set(conn.peer, { conn, nome: "", carro: null, visto: Date.now(), ping: null });
        participantes.add(conn.peer);
        aoMudarJogadores();
        chamarTodosConhecidos();
      });
      ligarConexao(conn, () => { clientes.delete(conn.peer); aoMudarJogadores(); });
    });
    peer.on("disconnected", () => { conectado = false; peer.reconnect(); aoMudarJogadores(); });
    peer.on("error", async (e) => {
      if (e?.type === "unavailable-id") {
        // alguém já assumiu o nosso id — provavelmente eu "voltei" depois de uma troca. Vira convidado.
        await entrar(nome, codigo, true);
        return;
      }
      mensagem = String(e?.type || "erro");
      aoMudarJogadores();
    });
    ligarPeerParaChamadas();
    aoMudarJogadores();
    return true;
  }

  async function entrar(apelido, cod, reconectando) {
    nome = limpar(apelido);
    papel = "convidado";
    if (!reconectando) codigo = limpar(cod, 8).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!codigo) { mensagem = "digite o código da sala"; aoMudarJogadores(); return; }

    if (!peer || peer.destroyed) {
      try { peer = await novoPeer(undefined); ligarPeerParaChamadas(); }
      catch (e) { mensagem = "não consegui conectar"; aoErro?.(e); aoMudarJogadores(); return; }
      peer.on("error", (e) => {
        if (conectado) return;
        mensagem = e?.type === "peer-unavailable" ? "sala não encontrada" : String(e?.type || "erro");
        aoMudarJogadores();
      });
    }

    conectado = false;
    const conn = peer.connect(PREFIXO + codigo, { reliable: false, serialization: "json" });
    conexaoAnfitriao = conn;
    conn.on("open", () => {
      conectado = true; trocandoServidor = false; mensagem = "";
      participantes.add(PREFIXO + codigo); participantes.add(meuId());
      aoMudarJogadores();
      chamarTodosConhecidos();
    });
    ligarConexao(conn, () => aoHospedeiroCaiu());
    if (!reconectando) {
      setTimeout(() => { if (!conectado) { mensagem = "sala não encontrada"; aoMudarJogadores(); } }, 8000);
    }
  }

  // ------------------------------------------------------- troca de servidor
  let tentandoMigrar = false;
  async function aoHospedeiroCaiu() {
    if (destruido || tentandoMigrar || papel !== "convidado") return;
    conectado = false;
    if (!doAnfitriao.length && participantes.size <= 1) {
      // ninguém mais na sala — não tem pra quem passar o servidor
      mensagem = "a sala fechou"; aoMudarJogadores(); return;
    }
    tentandoMigrar = true;
    trocandoServidor = true;
    mensagem = "o servidor caiu, escolhendo outro…";
    aoMudarJogadores();

    const idAntigo = PREFIXO + codigo;
    const candidatos = [...participantes].filter((id) => id && id !== idAntigo).sort();
    const novoAnfitriao = candidatos[0];

    if (novoAnfitriao && novoAnfitriao === meuId()) {
      mensagem = "assumindo como servidor…"; aoMudarJogadores();
      const nomeAtual = nome;
      const ok = await abrir(nomeAtual, true);
      tentandoMigrar = false;
      if (!ok) { mensagem = "não consegui assumir o servidor"; aoMudarJogadores(); }
      return;
    }

    // não fui eleito: espero um pouco (dando tempo pro eleito assumir o id) e reconecto
    const posicao = Math.max(0, candidatos.indexOf(meuId()));
    await espera(900 + posicao * 500);
    for (let tentativa = 0; tentativa < 8 && !destruido; tentativa++) {
      await entrar(nome, codigo, true);
      await espera(1200);
      if (conectado) break;
    }
    tentandoMigrar = false;
    if (!conectado) { mensagem = "não consegui reconectar ao servidor"; aoMudarJogadores(); }
  }

  // --------------------------------------------- ping e retransmissão de estado
  let ultimoEnvio = 0;
  let ultimoPing = 0;
  function bombear() {
    const agora = Date.now();
    if (agora - ultimoPing > PING_MS) {
      ultimoPing = agora;
      if (papel === "anfitriao") {
        for (const [id, c] of clientes) if (c.conn.open) enviarPara(id, { t: "ping", ts: agora });
      } else if (conexaoAnfitriao?.open) {
        try { conexaoAnfitriao.send({ t: "ping", ts: agora }); } catch {}
      }
    }
    if (agora - ultimoEnvio < 1000 / ENVIO_HZ) return;
    ultimoEnvio = agora;

    if (papel === "anfitriao") {
      for (const [id, c] of clientes) {
        if (agora - c.visto > 10000) { clientes.delete(id); participantes.delete(id); aoMudarJogadores(); continue; }
        if (!c.conn.open) continue;
        const j = [{ id: "anfitriao", idReal: meuId(), nome, anfitriao: true, carro: ultimoEstado }];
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
    temMidia: true,
    codigo: () => codigo,
    conectado: () => conectado,
    souAnfitriao: () => papel === "anfitriao",
    temAnfitriao: () => papel === "anfitriao" || conectado,

    abrirPartida: (apelido) => abrir(apelido, false),
    entrarPartida: (apelido, cod) => entrar(apelido, cod, false),

    enviarEstado(estado) { ultimoEstado = estado; bombear(); },

    emitirLargada() {
      if (papel !== "anfitriao") return;
      for (const [, c] of clientes) { if (c.conn.open) { try { c.conn.send({ t: "largada" }); } catch {} } }
    },

    jogadores() {
      if (papel === "anfitriao") {
        return [...clientes.entries()]
          .filter(([, c]) => c.carro)
          .map(([id, c]) => ({ id, nome: c.nome, ehAnfitriao: false, carro: c.carro, ping: c.ping }));
      }
      return doAnfitriao
        .filter((j) => j && j.carro)
        .map((j) => ({ id: String(j.id), nome: limpar(j.nome), ehAnfitriao: !!j.anfitriao, carro: j.carro, ping: j.anfitriao ? meuPingAoAnfitriao : null }));
    },

    meuPing: () => (papel === "anfitriao" ? 0 : meuPingAoAnfitriao),

    status() {
      if (trocandoServidor) return mensagem || "trocando de servidor…";
      if (mensagem) return mensagem;
      if (!papel) return "fora de uma sala";
      if (!conectado) return "conectando…";
      return papel === "anfitriao" ? `sala ${codigo} aberta` : `na sala ${codigo}`;
    },

    // --------------------------------------------------- áudio/vídeo
    async ligarMic(ligado) {
      const faixa = meuStream?.getAudioTracks().find((t) => t.readyState === "live");
      if (!ligado) { if (faixa) faixa.enabled = false; return true; }
      if (faixa) { faixa.enabled = true; return true; }
      try { await pegarFaixa("audio"); return true; } catch { return false; }
    },

    async ligarCam(ligado) {
      const faixa = meuStream?.getVideoTracks().find((t) => t.readyState === "live");
      if (!ligado) { if (faixa) faixa.enabled = false; return true; }
      if (faixa) { faixa.enabled = true; return true; }
      try { await pegarFaixa("video"); return true; } catch { return false; }
    },

    nomeDoId(id) {
      if (id === PREFIXO + codigo && papel !== "anfitriao") {
        return limpar(doAnfitriao.find((j) => j?.anfitriao)?.nome) || "Anfitrião";
      }
      if (papel === "anfitriao") return clientes.get(id)?.nome || "Jogador";
      return limpar(doAnfitriao.find((j) => j?.id === id)?.nome) || "Jogador";
    },

    streamLocal: () => meuStream,
    streamsRemotos: () => streamsRemotos,

    destruir() {
      destruido = true;
      meuStream?.getTracks().forEach((t) => t.stop());
      try { peer?.destroy(); } catch {}
    },
  };
}

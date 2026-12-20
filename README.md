# Fusca Baja — versão web multiplayer

Jogo em HTML5 (Three.js) com o modelo do Fusca separado em carroceria e rodas,
suspensão independente nas 4 rodas e multiplayer ponto a ponto (WebRTC/PeerJS):
**quem abre a sala é o servidor**, recebe o estado dos convidados e retransmite
para os outros.

## Publicar no GitHub Pages

1. Crie um repositório e suba **todo o conteúdo desta pasta** na raiz dele
   (ou em `docs/`).
2. No GitHub: **Settings → Pages → Source: Deploy from a branch**, escolha a
   branch e a pasta (`/root` ou `/docs`), salve.
3. Abra o endereço que o GitHub mostra (`https://SEU-USUARIO.github.io/REPO/`).

Precisa ser **https** — o WebRTC não funciona em `file://`. Para testar na sua
máquina antes de subir:

```
cd web
python -m http.server 8000
```

e abra `http://localhost:8000` (localhost conta como contexto seguro).

## Como jogar com duas pessoas

1. Um dos dois clica em **Abrir partida (anfitrião)** e lê o código que aparece
   no painel da direita (5 letras/números).
2. O outro digita esse código no campo **código da sala** e clica em
   **Entrar na partida**.
3. Os dois carros aparecem na pista. O anfitrião pode usar
   **Reposicionar todos na largada**.

Se a conexão não fechar entre redes diferentes (4G de um lado, Wi-Fi do outro),
é NAT simétrico: o PeerJS público só oferece STUN. Nesse caso, ou os dois ficam
na mesma rede, ou você aponta o PeerJS para um servidor com TURN editando a
criação do `Peer` em `rede-peer.js`:

```js
const p = new window.Peer(id, {
  config: { iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "turn:SEU-SERVIDOR:3478", username: "...", credential: "..." },
  ] },
});
```

## Arquivos

| arquivo | o que faz |
| --- | --- |
| `index.html` | página, HUD, menu e controles de toque |
| `app.js` | cena Three.js, câmera, controles, HUD e laço principal |
| `jogo.js` | física: suspensão por raycast, pneus, colisão e a pista |
| `rede-peer.js` | multiplayer WebRTC (anfitrião = servidor) |
| `FuscaCarroceria.glb` | carroceria sem as rodas |
| `FuscaRoda.glb` | uma roda, usada nas quatro posições |

Os parâmetros do carro estão no objeto `V`, no topo de `jogo.js`
(raio da roda, entre-eixos, curso e frequência da suspensão, força do motor,
atrito dos pneus). A pista fica em `montarObstaculos()`, no mesmo arquivo.

## Latência

Cada aparelho simula o próprio carro, então o acelerador responde na hora. Os
carros dos outros chegam pela rede com o estado **e as velocidades**, e são
projetados para onde provavelmente estão agora (`interpolar()` em `jogo.js`).
Com 100 ms de atraso isso derruba o erro de posição de ~2 m para ~0,2 m.

O ping de cada jogador (ida e volta até ele, medido a cada ~1,5 s) aparece do
lado do nome no painel "Na partida".

## Se o anfitrião cair

Quem abriu a sala é o servidor, mas se o aparelho dele travar, perder a conexão
ou fechar a aba, os outros não ficam na mão: assim que percebem que a conexão
com o servidor caiu, todos descobrem (pelo roteiro que já recebiam) quem mais
está na sala, e **o participante de menor id assume como novo servidor
sozinho**, sem precisar reabrir nada — só aparece "trocando de servidor…" no
painel por um instante. Quem não foi escolhido tenta reconectar automaticamente
no mesmo código. Se o antigo anfitrião voltar depois, ele percebe que o lugar
dele já foi ocupado e entra como convidado.

## Chat de voz e câmera

Com o botão 🎙️ (microfone) e 📷 (câmera) no painel "Na partida" dá para falar e
se ver durante a corrida — é uma chamada WebRTC direta entre os aparelhos,
separada da conexão que carrega a física do jogo, então um áudio/vídeo ruim não
atrapalha o carro. As telinhas aparecem no canto inferior direito. Isso só
funciona nesta versão hospedada (WebRTC de verdade); na versão de dentro do
artifact do Claude não dá, porque o canal usado lá (a capability `room`) só
carrega presença e eventos, não mídia.

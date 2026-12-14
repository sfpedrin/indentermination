let dados = { jogos: [], colecoes: [] };
let filtro = 'todos';        // todos | fav | recentes | oculto | loja:X | col:ID
let vistaInst = localStorage.getItem('vistaInst') || 'todos'; // todos | instalados | nao
let abertoId = null;         // jogo aberto na tela do jogo
let focoId = null;           // jogo mostrado na faixa de destaque
const $ = s => document.querySelector(s);

// ---------- Movimento (animações nativas do Chromium, respeitando "reduzir movimento") ----------
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let pedirEntrada = false;   // a vitrine só "entra" no começo e quando você troca de filtro ou estilo
let ultimoDestaque = null;
function entrada(g) {
  if (semMovimento()) return;
  [...g.querySelectorAll('.jogo')].slice(0, 30).forEach((c, i) => c.animate(
    [{ opacity: 0, transform: 'translateY(14px) scale(.97)' }, { opacity: 1, transform: 'none' }],
    { duration: 380, delay: i * 35, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
}

// ---------- Foco do teclado nos painéis laterais ----------
let voltarFoco = null;
function prenderFoco(painel) {
  voltarFoco = document.activeElement;
  $('#lateral').inert = true; $('main').inert = true;
  setTimeout(() => painel.querySelector('.g-fechar').focus(), 50);
}
function soltarFoco() {
  $('#lateral').inert = false; $('main').inert = false;
  if (voltarFoco && voltarFoco.isConnected) voltarFoco.focus();
  voltarFoco = null;
}

// ---------- Utilidades ----------
function matiz(nome) { let h = 0; for (const c of nome) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function sigla(nome) {
  const p = nome.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean);
  return (p.length > 1 ? p[0][0] + p[1][0] : (p[0] || '?').slice(0, 2)).toUpperCase();
}
function duracao(seg) {
  if (!seg) return '';
  const m = Math.floor(seg / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${Math.max(m, 1)} min`;
}
function quando(ts) {
  if (!ts) return '';
  const dias = Math.floor((Date.now() - ts) / 86400000);
  return dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`;
}
const tempoDe = j => Math.max(j.segundos || 0, j.segundosSteam || 0);
const ultimaDe = j => Math.max(j.ultimaVez || 0, j.ultimaSteam || 0, j.ultimaConta || 0);
function infoJogo(j) {
  const partes = [];
  if (tempoDe(j)) partes.push(`${duracao(tempoDe(j))} jogados`);
  else if (!ultimaDe(j)) partes.push('Ainda não jogou');
  if (ultimaDe(j)) partes.push(partes.length ? `última vez ${quando(ultimaDe(j))}` : `Jogado pela última vez ${quando(ultimaDe(j))}`);
  return partes.join(', ');
}
const url = f => /^https?:/i.test(f) ? f : 'file:///' + encodeURI(f.replace(/\\/g, '/')).replace(/#/g, '%23');
const achar = id => dados.jogos.find(j => j.id === id);
function el(tag, cls, texto) { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; }

// ---------- Filtro e ordem ----------
// Quando o filtro Instalados/Não instalados esconde tudo, diz o porquê em vez de só "nenhum jogo".
function vistaInstEsconde() {
  if (vistaInst === 'todos') return '';
  const v = vistaInst; vistaInst = 'todos';
  const n = lista().length; vistaInst = v;
  if (!n) return '';
  const tudo = n === 1 ? 'O único jogo daqui' : `Os ${n} jogos daqui`;
  return v === 'nao' ? `${tudo} ${n === 1 ? 'está instalado' : 'estão instalados'}. Toque em Todos, ao lado, para ver ${n === 1 ? 'ele' : 'eles'}.`
    : `Nenhum jogo daqui está instalado neste PC. Toque em Todos, ao lado, para ver ${n === 1 ? 'o jogo' : `os ${n}`}.`;
}
function lista() {
  const q = $('#busca').value.trim().toLowerCase();
  let r = dados.jogos.filter(j => {
    if (filtro === 'oculto') return j.oculto;
    if (j.oculto) return false;
    if (vistaInst === 'instalados' && j.naoInstalado) return false;
    if (vistaInst === 'nao' && !j.naoInstalado) return false;
    if (filtro === 'fav') return j.favorito;
    if (filtro === 'recentes') return ultimaDe(j);
    if (filtro.startsWith('loja:')) return j.loja === filtro.slice(5);
    if (filtro.startsWith('col:')) return (j.colecoes || []).includes(filtro.slice(4));
    return true;
  });
  if (q) r = r.filter(j => j.nome.toLowerCase().includes(q) || (j.etiquetas || []).some(t => t.toLowerCase().includes(q)));
  const ordem = filtro === 'recentes' && $('#ordem').value === 'nome' ? 'recente' : $('#ordem').value;
  if (ordem === 'tempo') r.sort((a, b) => tempoDe(b) - tempoDe(a));
  else if (ordem === 'recente') r.sort((a, b) => ultimaDe(b) - ultimaDe(a));
  return r;
}

// ---------- Menu lateral ----------
const ICONES = {
  explorar: '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  todos: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  fav: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6L12 4Z"/>',
  recentes: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  oculto: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z"/><path d="m4 4 16 16"/>',
  col: '<path d="M3.5 7.5a2 2 0 0 1 2-2H10l2 2h6.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9Z"/>'
};
const CORES_LOJA = { Steam: '#1b6fa8', Epic: '#3a3a44', GOG: '#7c3aed', Xbox: '#2e8b57', EA: '#e5484d', Ubisoft: '#2f6fe4', Amazon: '#f08a00', Manual: '#8a7f6a' };
// Logos das lojas (desenhos do Simple Icons, licença CC0), num quadradinho com a cor de cada uma.
const LOGOS_LOJA = {
  Steam: 'M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z',
  Epic: 'M3.537 0C2.165 0 1.66.506 1.66 1.879V18.44a4.262 4.262 0 00.02.433c.031.3.037.59.316.92.027.033.311.245.311.245.153.075.258.13.43.2l8.335 3.491c.433.199.614.276.928.27h.002c.314.006.495-.071.928-.27l8.335-3.492c.172-.07.277-.124.43-.2 0 0 .284-.211.311-.243.28-.33.285-.621.316-.92a4.261 4.261 0 00.02-.434V1.879c0-1.373-.506-1.88-1.878-1.88zm13.366 3.11h.68c1.138 0 1.688.553 1.688 1.696v1.88h-1.374v-1.8c0-.369-.17-.54-.523-.54h-.235c-.367 0-.537.17-.537.539v5.81c0 .369.17.54.537.54h.262c.353 0 .523-.171.523-.54V8.619h1.373v2.143c0 1.144-.562 1.71-1.7 1.71h-.694c-1.138 0-1.7-.566-1.7-1.71V4.82c0-1.144.562-1.709 1.7-1.709zm-12.186.08h3.114v1.274H6.117v2.603h1.648v1.275H6.117v2.774h1.74v1.275h-3.14zm3.816 0h2.198c1.138 0 1.7.564 1.7 1.708v2.445c0 1.144-.562 1.71-1.7 1.71h-.799v3.338h-1.4zm4.53 0h1.4v9.201h-1.4zm-3.13 1.235v3.392h.575c.354 0 .523-.171.523-.54V4.965c0-.368-.17-.54-.523-.54zm-3.74 10.147a1.708 1.708 0 01.591.108 1.745 1.745 0 01.49.299l-.452.546a1.247 1.247 0 00-.308-.195.91.91 0 00-.363-.068.658.658 0 00-.28.06.703.703 0 00-.224.163.783.783 0 00-.151.243.799.799 0 00-.056.299v.008a.852.852 0 00.056.31.7.7 0 00.157.245.736.736 0 00.238.16.774.774 0 00.303.058.79.79 0 00.445-.116v-.339h-.548v-.565H7.37v1.255a2.019 2.019 0 01-.524.307 1.789 1.789 0 01-.683.123 1.642 1.642 0 01-.602-.107 1.46 1.46 0 01-.478-.3 1.371 1.371 0 01-.318-.455 1.438 1.438 0 01-.115-.58v-.008a1.426 1.426 0 01.113-.57 1.449 1.449 0 01.312-.46 1.418 1.418 0 01.474-.309 1.58 1.58 0 01.598-.111 1.708 1.708 0 01.045 0zm11.963.008a2.006 2.006 0 01.612.094 1.61 1.61 0 01.507.277l-.386.546a1.562 1.562 0 00-.39-.205 1.178 1.178 0 00-.388-.07.347.347 0 00-.208.052.154.154 0 00-.07.127v.008a.158.158 0 00.022.084.198.198 0 00.076.066.831.831 0 00.147.06c.062.02.14.04.236.061a3.389 3.389 0 01.43.122 1.292 1.292 0 01.328.17.678.678 0 01.207.24.739.739 0 01.071.337v.008a.865.865 0 01-.081.382.82.82 0 01-.229.285 1.032 1.032 0 01-.353.18 1.606 1.606 0 01-.46.061 2.16 2.16 0 01-.71-.116 1.718 1.718 0 01-.593-.346l.43-.514c.277.223.578.335.9.335a.457.457 0 00.236-.05.157.157 0 00.082-.142v-.008a.15.15 0 00-.02-.077.204.204 0 00-.073-.066.753.753 0 00-.143-.062 2.45 2.45 0 00-.233-.062 5.036 5.036 0 01-.413-.113 1.26 1.26 0 01-.331-.16.72.72 0 01-.222-.243.73.73 0 01-.082-.36v-.008a.863.863 0 01.074-.359.794.794 0 01.214-.283 1.007 1.007 0 01.34-.185 1.423 1.423 0 01.448-.066 2.006 2.006 0 01.025 0zm-9.358.025h.742l1.183 2.81h-.825l-.203-.499H8.623l-.198.498h-.81zm2.197.02h.814l.663 1.08.663-1.08h.814v2.79h-.766v-1.602l-.711 1.091h-.016l-.707-1.083v1.593h-.754zm3.469 0h2.235v.658h-1.473v.422h1.334v.61h-1.334v.442h1.493v.658h-2.255zm-5.3.897l-.315.793h.624zm-1.145 5.19h8.014l-4.09 1.348z',
  GOG: 'M7.15 15.24H4.36a.4.4 0 0 0-.4.4v2c0 .21.18.4.4.4h2.8v1.32h-3.5c-.56 0-1.02-.46-1.02-1.03v-3.39c0-.56.46-1.02 1.03-1.02h3.48v1.32zM8.16 11.54c0 .58-.47 1.05-1.05 1.05H2.63v-1.35h3.78a.4.4 0 0 0 .4-.4V6.39a.4.4 0 0 0-.4-.4H4.39a.4.4 0 0 0-.41.4v2.02c0 .23.18.4.4.4H6v1.35H3.68c-.58 0-1.05-.46-1.05-1.04V5.68c0-.57.47-1.04 1.05-1.04H7.1c.58 0 1.05.47 1.05 1.04v5.86zM21.36 19.36h-1.32v-4.12h-.93a.4.4 0 0 0-.4.4v3.72h-1.33v-4.12h-.93a.4.4 0 0 0-.4.4v3.72h-1.33v-4.42c0-.56.46-1.02 1.03-1.02h5.61v5.44zM21.37 11.54c0 .58-.47 1.05-1.05 1.05h-4.48v-1.35h3.78a.4.4 0 0 0 .4-.4V6.39a.4.4 0 0 0-.4-.4h-2.03a.4.4 0 0 0-.4.4v2.02c0 .23.18.4.4.4h1.62v1.35H16.9c-.58 0-1.05-.46-1.05-1.04V5.68c0-.57.47-1.04 1.05-1.04h3.43c.58 0 1.05.47 1.05 1.04v5.86zM13.72 4.64h-3.44c-.58 0-1.04.47-1.04 1.04v3.44c0 .58.46 1.04 1.04 1.04h3.44c.57 0 1.04-.46 1.04-1.04V5.68c0-.57-.47-1.04-1.04-1.04m-.3 1.75v2.02a.4.4 0 0 1-.4.4h-2.03a.4.4 0 0 1-.4-.4V6.4c0-.22.17-.4.4-.4H13c.23 0 .4.18.4.4zM12.63 13.92H9.24c-.57 0-1.03.46-1.03 1.02v3.39c0 .57.46 1.03 1.03 1.03h3.39c.57 0 1.03-.46 1.03-1.03v-3.39c0-.56-.46-1.02-1.03-1.02m-.3 1.72v2a.4.4 0 0 1-.4.4v-.01H9.94a.4.4 0 0 1-.4-.4v-1.99c0-.22.18-.4.4-.4h2c.22 0 .4.18.4.4zM23.49 1.1a1.74 1.74 0 0 0-1.24-.52H1.75A1.74 1.74 0 0 0 0 2.33v19.34a1.74 1.74 0 0 0 1.75 1.75h20.5A1.74 1.74 0 0 0 24 21.67V2.33c0-.48-.2-.92-.51-1.24m0 20.58a1.23 1.23 0 0 1-1.24 1.24H1.75A1.23 1.23 0 0 1 .5 21.67V2.33a1.23 1.23 0 0 1 1.24-1.24h20.5a1.24 1.24 0 0 1 1.24 1.24v19.34z',
  Xbox: 'M4.102 21.033C6.211 22.881 8.977 24 12 24c3.026 0 5.789-1.119 7.902-2.967 1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912C23.002 17.48 24 14.861 24 12.004c0-3.34-1.365-6.362-3.57-8.536 0 0-.027-.022-.082-.042-.063-.022-.152-.045-.281-.045-.592 0-1.985.434-4.805 3.246zM3.654 3.426c-.057.02-.082.041-.086.042C1.365 5.642 0 8.664 0 12.004c0 2.854.998 5.473 2.661 7.533-1.401-2.605 3.579-9.951 6.08-12.91-2.82-2.813-4.216-3.245-4.806-3.245-.131 0-.223.021-.281.046v-.002zM12 3.551S9.055 1.828 6.755 1.746c-.903-.033-1.454.295-1.521.339C7.379.646 9.659 0 11.984 0H12c2.334 0 4.605.646 6.766 2.085-.068-.046-.615-.372-1.52-.339C14.946 1.828 12 3.545 12 3.545v.006z',
  EA: 'M16.635 6.162l-5.928 9.377H4.24l1.508-2.3h4.024l1.474-2.335H2.264L.79 13.239h2.156L0 17.84h12.072l4.563-7.259 1.652 2.66h-1.401l-1.473 2.299h4.347l1.473 2.3H24zm-11.461.107L3.7 8.604l9.52-.035 1.474-2.3z',
  Ubisoft: 'M23.561 11.988C23.301-.304 6.954-4.89.656 6.634c.282.206.661.477.943.672a11.747 11.747 0 00-.976 3.067 11.885 11.885 0 00-.184 2.071C.439 18.818 5.621 24 12.005 24c6.385 0 11.556-5.17 11.556-11.556v-.455zm-20.27 2.06c-.152 1.246-.054 1.636-.054 1.788l-.282.098c-.108-.206-.37-.932-.488-1.908C2.163 10.308 4.7 6.96 8.57 6.33c3.544-.52 6.937 1.68 7.728 4.758l-.282.098c-.087-.087-.228-.336-.77-.878-4.281-4.281-11.002-2.32-11.956 3.74zm11.002 2.081a3.145 3.145 0 01-2.59 1.355 3.15 3.15 0 01-3.155-3.155 3.159 3.159 0 012.927-3.144c1.018-.043 1.972.51 2.416 1.398a2.58 2.58 0 01-.455 2.95c.293.205.575.4.856.595zm6.58.12c-1.669 3.782-5.106 5.766-8.77 5.712-7.034-.347-9.083-8.466-4.38-11.393l.207.206c-.076.108-.358.325-.791 1.182-.51 1.041-.672 2.081-.607 2.732.369 5.67 8.314 6.83 11.045 1.214C21.057 8.217 11.822.401 3.626 6.374l-.184-.184C5.599 2.808 9.816 1.3 13.837 2.309c6.147 1.55 9.453 7.956 7.035 13.94z',
  Amazon: 'M.045 18.02c.072-.116.187-.124.348-.022 3.636 2.11 7.594 3.166 11.87 3.166 2.852 0 5.668-.533 8.447-1.595l.315-.14c.138-.06.234-.1.293-.13.226-.088.39-.046.525.13.12.174.09.336-.12.48-.256.19-.6.41-1.006.654-1.244.743-2.64 1.316-4.185 1.726a17.617 17.617 0 01-10.951-.577 17.88 17.88 0 01-5.43-3.35c-.1-.074-.151-.15-.151-.22 0-.047.021-.09.051-.13zm6.565-6.218c0-1.005.247-1.863.743-2.577.495-.71 1.17-1.25 2.04-1.615.796-.335 1.756-.575 2.912-.72.39-.046 1.033-.103 1.92-.174v-.37c0-.93-.105-1.558-.3-1.875-.302-.43-.78-.65-1.44-.65h-.182c-.48.046-.896.196-1.246.46-.35.27-.575.63-.675 1.096-.06.3-.206.465-.435.51l-2.52-.315c-.248-.06-.372-.18-.372-.39 0-.046.007-.09.022-.15.247-1.29.855-2.25 1.82-2.88.976-.616 2.1-.975 3.39-1.05h.54c1.65 0 2.957.434 3.888 1.29.135.15.27.3.405.48.12.165.224.314.283.45.075.134.15.33.195.57.06.254.105.42.135.51.03.104.062.3.076.615.01.313.02.493.02.553v5.28c0 .376.06.72.165 1.036.105.313.21.54.315.674l.51.674c.09.136.136.256.136.36 0 .12-.06.226-.18.314-1.2 1.05-1.86 1.62-1.963 1.71-.165.135-.375.15-.63.045a6.062 6.062 0 01-.526-.496l-.31-.347a9.391 9.391 0 01-.317-.42l-.3-.435c-.81.886-1.603 1.44-2.4 1.665-.494.15-1.093.227-1.83.227-1.11 0-2.04-.343-2.76-1.034-.72-.69-1.08-1.665-1.08-2.94l-.05-.076zm3.753-.438c0 .566.14 1.02.425 1.364.285.34.675.512 1.155.512.045 0 .106-.007.195-.02.09-.016.134-.023.166-.023.614-.16 1.08-.553 1.424-1.178.165-.28.285-.58.36-.91.09-.32.12-.59.135-.8.015-.195.015-.54.015-1.005v-.54c-.84 0-1.484.06-1.92.18-1.275.36-1.92 1.17-1.92 2.43l-.035-.02zm9.162 7.027c.03-.06.075-.11.132-.17.362-.243.714-.41 1.05-.5a8.094 8.094 0 011.612-.24c.14-.012.28 0 .41.03.65.06 1.05.168 1.172.33.063.09.099.228.099.39v.15c0 .51-.149 1.11-.424 1.8-.278.69-.664 1.248-1.156 1.68-.073.06-.14.09-.197.09-.03 0-.06 0-.09-.012-.09-.044-.107-.12-.064-.24.54-1.26.806-2.143.806-2.64 0-.15-.03-.27-.087-.344-.145-.166-.55-.257-1.224-.257-.243 0-.533.016-.87.046-.363.045-.7.09-1 .135-.09 0-.148-.014-.18-.044-.03-.03-.036-.047-.02-.077 0-.017.006-.03.02-.063v-.06z',
  Manual: 'M12 3a1.6 1.6 0 0 1 1.6 1.6v5.8h5.8a1.6 1.6 0 0 1 0 3.2h-5.8v5.8a1.6 1.6 0 0 1-3.2 0v-5.8H4.6a1.6 1.6 0 0 1 0-3.2h5.8V4.6A1.6 1.6 0 0 1 12 3Z'
};
function iconeDe(id) {
  if (id.startsWith('loja:')) { const l = id.slice(5); const d = LOGOS_LOJA[l]; return `<i class="ico-loja" style="--c:${CORES_LOJA[l] || '#555'}">${d ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>` : l[0]}</i>`; }
  const d = ICONES[id.startsWith('col:') ? 'col' : id];
  return d ? `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>` : '';
}
// Ícones desenhados dos botões (traço fino, mesma família dos ícones do menu).
const SVG = {
  play: '<path d="M8 5.2v13.6L19 12 8 5.2Z" fill="currentColor"/>',
  voltar: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  pasta: ICONES.col, estrela: ICONES.fav, biblioteca: ICONES.todos,
  loja: '<path d="M5 8h14l-1.2 11a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  lixeira: '<path d="M4.5 7h15"/><path d="M9.5 7V5.2a1.2 1.2 0 0 1 1.2-1.2h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/><path d="m6.5 7 .9 11.3a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9L17.5 7"/><path d="M10.3 11v5.4M13.7 11v5.4"/>',
  recarregar: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  paleta: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.1-.9-1.5-.9-2.5 0-1 .8-1.8 1.8-1.8h2.1a3.7 3.7 0 0 0 3.7-3.7C20.5 6.9 16.7 3.5 12 3.5Z"/><circle cx="7.8" cy="11.2" r="1"/><circle cx="10.6" cy="7.6" r="1"/><circle cx="15.1" cy="7.9" r="1"/>',
  engrenagem: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 7.8h.01"/>',
  globo: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.4 2.6 3.4 5.4 3.4 8.5s-1 5.9-3.4 8.5c-2.4-2.6-3.4-5.4-3.4-8.5s1-5.9 3.4-8.5Z"/>',
  baixar: '<path d="M12 4v11"/><path d="m7 10.5 5 4.5 5-4.5"/><path d="M5 20h14"/>',
  fechar: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  esq: '<path d="m14.5 6-6 6 6 6"/>', dir: '<path d="m9.5 6 6 6-6 6"/>'
};
const svg = n => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[n] || ''}</svg>`;
function iconeEm(b, n, texto) { b.innerHTML = svg(n); if (texto) b.append(el('span', '', texto)); }

function itemMenu(id, rotulo, n, apagavel) {
  const b = el('button', 'item' + (filtro === id ? ' ativo' : ''));
  b.dataset.filtro = id;
  const rot = el('span', 'rot'); rot.innerHTML = iconeDe(id); rot.append(rotulo); b.append(rot);
  const dir = el('span', '', String(n));
  if (apagavel) {
    const x = el('span', 'apagar', '×');
    x.title = 'Apagar coleção';
    x.dataset.apagar = id.slice(4);
    b.append(x);
  }
  b.append(dir);
  return b;
}
function desenharMenu() {
  const visiveis = dados.jogos.filter(j => !j.oculto);
  const m = $('#menu');
  m.replaceChildren();
  m.append(itemMenu('explorar', 'Explorar', '✦'));
  m.append(itemMenu('todos', 'Todos os jogos', visiveis.length));
  m.append(itemMenu('fav', 'Favoritos', visiveis.filter(j => j.favorito).length));
  m.append(itemMenu('recentes', 'Jogados há pouco', visiveis.filter(ultimaDe).length));

  m.append(el('div', 'sec', 'Lojas'));
  const por = {};
  for (const j of visiveis) por[j.loja] = (por[j.loja] || 0) + 1;
  for (const [loja, n] of Object.entries(por)) m.append(itemMenu('loja:' + loja, loja, n));

  m.append(el('div', 'sec', 'Coleções'));
  for (const c of dados.colecoes) m.append(itemMenu('col:' + c.id, c.nome, visiveis.filter(j => (j.colecoes || []).includes(c.id)).length, true));
  const inp = el('input', 'nova-col');
  inp.id = 'nova-col'; inp.placeholder = 'Nova coleção e Enter'; inp.maxLength = 40;
  m.append(inp);

  const ocultos = dados.jogos.filter(j => j.oculto).length;
  if (ocultos) { m.append(el('div', 'sec', 'Outros')); m.append(itemMenu('oculto', 'Ocultos', ocultos)); }
}

// ---------- Destaque ----------
function desenharDestaque() {
  const l = lista();
  let j = achar(focoId);
  if (!j || !l.includes(j)) j = [...l].sort((a, b) => ultimaDe(b) - ultimaDe(a))[0];
  const d = $('#destaque');
  if (!j) { d.classList.remove('com-hero'); d.style.backgroundImage = ''; d.style.setProperty('--matiz', 225); $('#d-nome').textContent = 'Nenhum jogo aqui'; $('#d-loja').textContent = ''; $('#d-info').textContent = ''; $('#d-sigla').textContent = ''; $('#d-jogar').hidden = true; $('#d-detalhes').hidden = true; return; }
  $('#d-jogar').hidden = false; $('#d-detalhes').hidden = false;
  if (ultimoDestaque !== j.id && !semMovimento()) $('.d-texto').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  ultimoDestaque = j.id;
  d.dataset.id = j.id;
  d.style.setProperty('--matiz', matiz(j.nome));
  $('#d-loja').textContent = j.loja;
  $('#d-nome').textContent = j.nome;
  $('#d-info').textContent = infoJogo(j);
  $('#d-sigla').textContent = sigla(j.nome);
  const arte = visual().faixa !== 'lisa';
  d.classList.toggle('sem-arte', !arte);
  d.classList.toggle('com-hero', !!j.hero && arte);
  d.style.backgroundImage = j.hero && arte ? `url("${url(j.hero)}")` : '';
}

// ---------- Vitrine ----------
// Capa desenhada para quem não tem arte: ícone do programa num vidro e o nome grande.
function capaGerada(p, j) {
  p.classList.add('gerada');
  if (j.icone) { const t = el('span', 'pg-ico'); const i = el('i'); i.style.backgroundImage = `url("${url(j.icone)}")`; t.append(i); p.append(t); }
  p.append(el('span', 'pg-nome', j.nome));
}
// Capa deitada (de outra loja ou imagem sua): mostra inteira, com a mesma imagem desfocada preenchendo o fundo.
const larguras = new Map();
function marcarLarga(p, src) {
  const aplicar = larga => { if (!larga) return; p.classList.add('larga'); const f = el('i', 'larga-frente'); f.style.backgroundImage = p.style.backgroundImage; p.prepend(f); };
  if (larguras.has(src)) return aplicar(larguras.get(src));
  const im = new Image();
  im.onload = () => { const l = im.naturalWidth > im.naturalHeight * 1.05; larguras.set(src, l); aplicar(l); };
  im.src = url(src);
}
function criarCard(j) {
  const c = el('div', 'jogo' + (j.naoInstalado ? ' nao-inst' : ''));
  c.tabIndex = 0;
  c.dataset.id = j.id;
  c.style.setProperty('--h', matiz(j.nome));
  const p = el('div', 'poster' + (j.capa ? ' com-capa' : ''));
  if (j.capa) { p.style.backgroundImage = `url("${url(j.capa)}")`; marcarLarga(p, j.capa); }
  p.append(el('span', 'chip', j.naoInstalado ? j.loja + ' · não instalado' : j.loja), el('b', '', sigla(j.nome)));
  if (!j.capa) capaGerada(p, j);
  if (j.favorito) p.append(el('span', 'estrela', '★'));
  c.append(p, el('div', 'nome', j.nome), el('div', 'loja-lista', j.loja));
  if (tempoDe(j)) c.append(el('div', 'tempo', duracao(tempoDe(j))));
  return c;
}
function prateleira(titulo, jogos) {
  const s = el('section', 'prateleira');
  s.append(el('h3', '', titulo));
  const fila = el('div', 'fila');
  for (const j of jogos) fila.append(criarCard(j));
  s.append(fila);
  return s;
}
function desenharGrade() {
  const l = lista();
  const g = $('#grade');
  const modo = visual().layout;
  g.className = modo === 'lista' ? 'lista' : modo === 'prateleiras' ? 'prateleiras' : '';
  g.replaceChildren();
  if (modo === 'prateleiras' && l.length) {
    const rec = l.filter(ultimaDe).sort((a, b) => ultimaDe(b) - ultimaDe(a)).slice(0, 12);
    const fav = l.filter(j => j.favorito);
    if (rec.length) g.append(prateleira('Continuar jogando', rec));
    if (fav.length) g.append(prateleira('Favoritos', fav));
    const lojas = [...new Set(l.map(j => j.loja))];
    for (const loja of lojas) g.append(prateleira(loja, l.filter(j => j.loja === loja)));
  } else {
    l.forEach((j, i) => { const c = criarCard(j); c.style.setProperty('--i', Math.min(i, 14)); g.append(c); });
  }
  if (pedirEntrada) { pedirEntrada = false; entrada(g); }
  const v = $('#vazio');
  v.hidden = l.length > 0;
  if (!l.length) {
    v.textContent = dados.jogos.length === 0 ? 'Nenhum jogo encontrado ainda. Use os botões de procurar jogos (↻) ou adicionar jogo (+), no pé do menu.'
      : filtro === 'fav' ? 'Você ainda não favoritou nenhum jogo. Abra um jogo e clique em Favoritar.'
      : filtro === 'recentes' ? 'Os jogos que você abrir por aqui aparecem nesta lista.'
      : vistaInstEsconde() ? vistaInstEsconde()
      : 'Nenhum jogo combina com esse filtro ou busca.';
  }
  const ni = l.filter(j => j.naoInstalado).length;
  $('#contagem').textContent = `${l.length} ${l.length === 1 ? 'jogo' : 'jogos'}` + (ni && vistaInst === 'todos' ? ` · ${l.length - ni} instalados` : '');
  document.querySelectorAll('#seg-inst button').forEach(b => b.classList.toggle('on', b.dataset.inst === vistaInst));
  $('#aviso-steam').hidden = !!(dados.config.contas && dados.config.contas.steam) || localStorage.getItem('avisoSteam') === 'fechado';
}

function aplicarVista() {
  const ex = filtro === 'explorar';
  $('#explorar').hidden = !ex || !!abertoId || !!lojaAberta;
  $('#biblioteca').hidden = ex || !!abertoId;
  if (ex && !exCarregado) carregarExplorar(false);
}
function desenharTudo() { desenharMenu(); aplicarVista(); desenharDestaque(); desenharGrade(); if (abertoId) desenharJogo(); }

// ---------- Tela do jogo ----------
function chip(texto, on, dados_) {
  const b = el('button', 'chip-e' + (on ? ' on' : ''), texto);
  Object.assign(b.dataset, dados_ || {});
  return b;
}
function temLoja(j) { return !!(j.steamAppId || j.loja === 'Epic'); }
function dataCurta(ts) { return new Date(ts).toLocaleDateString('pt-BR'); }
function statCard(valor, rotulo) { const d = el('div', 'stat'); d.append(el('b', '', valor), el('span', '', rotulo)); return d; }

function desenharJogo() {
  const j = achar(abertoId);
  if (!j) return fecharJogo();
  const t = $('#tela-jogo');
  t.style.setProperty('--h', matiz(j.nome));
  const hero = $('#tj-hero'), img = j.hero || j.capa;
  hero.classList.toggle('com-img', !!img);
  hero.style.backgroundImage = img ? `url("${url(img)}")` : '';
  const pos = $('#tj-poster');
  pos.className = 'poster' + (j.capa ? ' com-capa' : '');
  pos.style.backgroundImage = j.capa ? `url("${url(j.capa)}")` : '';
  pos.querySelector('b').textContent = sigla(j.nome);
  pos.querySelectorAll('.pg-ico,.pg-nome').forEach(x => x.remove());
  if (!j.capa) capaGerada(pos, j);
  $('#tj-loja').textContent = j.familia ? `${j.loja} · Família${j.dono ? ' (de ' + j.dono + ')' : ''}` : j.loja;
  $('#tj-nome').textContent = j.nome;
  const meta = [j.desenvolvedora, j.lancamento, (j.generos || []).join(', ')].filter(Boolean).join(' · ');
  $('#tj-meta').textContent = meta; $('#tj-meta').hidden = !meta;
  iconeEm($('#tj-jogar'), j.naoInstalado ? 'baixar' : j.lancar && j.lancar.tipo === 'pasta' ? 'pasta' : 'play', j.naoInstalado ? 'Instalar na ' + j.loja : j.lancar && j.lancar.tipo === 'pasta' ? 'Abrir pasta do jogo' : 'Jogar');
  mostrarArte([j.hero, j.capa]);
  $('#tj-pasta').hidden = !j.pasta;
  $('#tj-desinstalar').hidden = !!j.naoInstalado || !(j.pasta || j.loja === 'Xbox');
  $('#tj-loja-btn').hidden = !temLoja(j);
  const fav = $('#tj-fav'), tf = j.favorito ? 'Tirar dos favoritos' : 'Favoritar';
  fav.classList.toggle('on', !!j.favorito); fav.dataset.dica = tf; fav.setAttribute('aria-label', tf); fav.setAttribute('aria-pressed', j.favorito ? 'true' : 'false');
  if (dicaAlvo === fav) mostrarDica(fav);
  $('#tj-desc').textContent = j.descricao || 'Ainda não tenho a descrição deste jogo. Jogos da Steam recebem sozinhos; para os outros, use a chave do SteamGridDB em Configurações para capas.';
  $('#tj-desc').classList.toggle('sem', !j.descricao);

  const st = $('#tj-stats'); st.replaceChildren();
  const total = tempoDe(j);
  let sub = 'tempo jogado';
  if (j.segundosSteam && j.segundos) sub = `Steam: ${duracao(j.segundosSteam)}; Ludoteca: ${duracao(j.segundos)}`;
  st.append(statCard(total ? duracao(total) : 'Nenhum', sub));
  const ult = ultimaDe(j);
  st.append(statCard(ult ? quando(ult) : 'Nunca', ult ? `última vez, em ${dataCurta(ult)}` : 'última vez que jogou'));
  const ncol = (j.colecoes || []).length;
  st.append(statCard(j.favorito ? 'Sim' : 'Não', `favorito · ${ncol} ${ncol === 1 ? 'coleção' : 'coleções'}`));

  const et = $('#tj-etiquetas'); et.replaceChildren();
  const tags = j.etiquetas || [];
  if (!tags.length) et.append(el('span', 'sem', 'Nenhuma ainda. Exemplos: Terminar, Co-op.'));
  for (const tg of tags) et.append(chip(tg + ' ×', false, { tag: tg }));

  const co = $('#tj-colecoes'); co.replaceChildren();
  if (!dados.colecoes.length) co.append(el('span', 'sem', 'Crie uma coleção no menu da esquerda.'));
  for (const c of dados.colecoes) co.append(chip(c.nome, (j.colecoes || []).includes(c.id), { col: c.id }));

  const dl = $('#tj-detalhes'); dl.replaceChildren();
  const linha = (r, v) => { if (v) dl.append(el('dt', '', r), el('dd', '', v)); };
  linha('Loja', j.loja);
  linha('Origem', j.manual ? 'Adicionado por você' : j.naoInstalado ? `Da sua conta ${j.loja} (não instalado)` : 'Achado sozinho no PC');
  linha('Abre', j.lancar ? (j.lancar.tipo === 'url' ? 'Pela loja' : j.lancar.tipo === 'exe' ? 'Pelo programa' : 'Só abre a pasta') : '');
  linha('Pasta', j.pasta);
  if (j.manual && j.lancar && j.lancar.alvo) linha('Programa', j.lancar.alvo);
  linha('ID na Steam', j.steamAppId);

  const nota = $('#tj-nota');
  if (document.activeElement !== nota) nota.value = j.nota || '';
  $('#tj-remover').hidden = !j.manual;
  $('#tj-ocultar').textContent = j.oculto ? 'Voltar a mostrar na biblioteca' : 'Esconder da biblioteca';
}

let rolagemGrade = 0, ultimoCard = null;
function abrirJogo(id) {
  rolagemGrade = $('#grade').scrollTop; ultimoCard = id;
  abertoId = id; focoId = id;
  desenharJogo();
  if (lojaAberta) fecharLojaJogo(true);
  $('#biblioteca').hidden = true;
  $('#explorar').hidden = true;
  const t = $('#tela-jogo'); t.hidden = false; t.scrollTop = 0;
  if (!semMovimento()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  if (document.body.classList.contains('modo-controle')) $('#tj-jogar').focus({ preventScroll: true });
}
function fecharJogo() {
  if (!abertoId && $('#tela-jogo').hidden) return;
  abertoId = null;
  $('#tela-jogo').hidden = true;
  mostrarArte(null);
  aplicarVista();
  $('#grade').scrollTop = rolagemGrade;
  const c = ultimoCard && document.querySelector(`.jogo[data-id="${CSS.escape(ultimoCard)}"]`);
  if (c) c.focus({ preventScroll: true });
}

// Painel lateral de Aparência (usa o véu escuro)
function fecharGaveta() {
  const ap = $('#aparencia');
  if (ap.classList.contains('aberta')) soltarFoco();
  ap.classList.remove('aberta');
  ap.setAttribute('aria-hidden', 'true');
  $('#veu').classList.remove('aberto');
  setTimeout(() => { if (!ap.classList.contains('aberta')) $('#veu').hidden = true; }, 260);
}

// ---------- Ações ----------
async function salvarJogo(id, patch) {
  dados = await window.api.salvarJogo(id, patch);
  desenharTudo();
}

document.addEventListener('click', async e => {
  const apagar = e.target.closest('[data-apagar]');
  if (apagar) {
    e.stopPropagation();
    const c = dados.colecoes.find(x => x.id === apagar.dataset.apagar);
    if (c && confirm(`Apagar a coleção "${c.nome}"? Os jogos continuam na biblioteca.`)) {
      dados = await window.api.salvarColecoes(dados.colecoes.filter(x => x.id !== c.id));
      if (filtro === 'col:' + c.id) filtro = 'todos';
      desenharTudo();
    }
    return;
  }
  const item = e.target.closest('.item');
  if (item) { if (abertoId) fecharJogo(); if (lojaAberta) fecharLojaJogo(); filtro = item.dataset.filtro; pedirEntrada = true; desenharTudo(); return; }
  const jogo = e.target.closest('.jogo');
  if (jogo) { abrirJogo(jogo.dataset.id); return; }

  const g = e.target.closest('#tela-jogo');
  if (g && abertoId) {
    const j = achar(abertoId);
    const tag = e.target.closest('[data-tag]');
    const col = e.target.closest('[data-col]');
    if (tag) return salvarJogo(j.id, { etiquetas: (j.etiquetas || []).filter(t => t !== tag.dataset.tag) });
    if (col) {
      const s = new Set(j.colecoes || []);
      s.has(col.dataset.col) ? s.delete(col.dataset.col) : s.add(col.dataset.col);
      return salvarJogo(j.id, { colecoes: [...s] });
    }
    if (e.target.closest('#tj-voltar')) fecharJogo();
    else if (e.target.closest('#tj-jogar')) { dados = await window.api.jogar(j.id); desenharTudo(); }
    else if (e.target.closest('#tj-capa-btn')) { dados = await window.api.capaPropria(j.id); desenharTudo(); }
    else if (e.target.closest('#tj-fundo-btn')) { dados = await window.api.fundoProprio(j.id); desenharTudo(); }
    else if (e.target.closest('#tj-buscar-capa')) abrirBuscaCapa(j);
    else if (e.target.closest('#tj-pasta')) window.api.abrirPasta(j.id);
    else if (e.target.closest('#tj-desinstalar')) {
      if (!confirm(`Desinstalar "${j.nome}" deste PC?\n\nA Ludoteca vai abrir o desinstalador da loja ou do jogo, e você confirma por lá. O jogo continua na biblioteca se for da sua conta.`)) return;
      const r = await window.api.desinstalar(j.id);
      const a = $('#aviso'); a.textContent = (r && r.msg) || 'Não consegui abrir o desinstalador.'; a.hidden = false;
      clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, 9000);
    }
    else if (e.target.closest('#tj-loja-btn')) window.api.abrirLoja(j.id);
    else if (e.target.closest('#tj-fav')) return salvarJogo(j.id, { favorito: !j.favorito });
    else if (e.target.closest('#tj-remover')) { if (confirm(`Remover "${j.nome}" da biblioteca? O programa em si não é apagado do PC.`)) { dados = await window.api.removerJogo(j.id); fecharJogo(); desenharTudo(); } return; }
    else if (e.target.closest('#tj-ocultar')) { await salvarJogo(j.id, { oculto: !j.oculto }); return fecharJogo(); }
    return;
  }
  if (e.target.id === 'veu') fecharGaveta();
});

$('#d-jogar').addEventListener('click', async () => { const id = $('#destaque').dataset.id; if (id) dados = await window.api.jogar(id); desenharTudo(); });
$('#d-detalhes').addEventListener('click', () => { const id = $('#destaque').dataset.id; if (id) abrirJogo(id); });
$('#adicionar').addEventListener('click', async () => { dados = await window.api.adicionar(); desenharTudo(); });
$('#atualizar').addEventListener('click', carregar);
$('#busca').addEventListener('input', desenharTudo);
$('#ordem').addEventListener('change', desenharTudo);
document.addEventListener('keydown', e => {
  const jogo = e.target.closest && e.target.closest('.jogo');
  if (jogo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrirJogo(jogo.dataset.id); }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (!$('#visor').hidden) fecharVisor();
  else if ($('#aparencia').classList.contains('aberta')) fecharGaveta(); else if (abertoId) fecharJogo(); else if (lojaAberta) fecharLojaJogo();
});

// Passar o mouse sobre um pôster troca a faixa de destaque.
$('#grade').addEventListener('mouseover', e => {
  const jogo = e.target.closest('.jogo');
  if (jogo && jogo.dataset.id !== focoId) { focoId = jogo.dataset.id; desenharDestaque(); }
});

// Nova coleção
document.addEventListener('keydown', async e => {
  if (e.target.id === 'nova-col' && e.key === 'Enter') {
    const nome = e.target.value.trim();
    if (!nome) return;
    dados = await window.api.salvarColecoes([...dados.colecoes, { id: 'c' + Date.now().toString(36), nome }]);
    desenharTudo();
  }
  if (e.target.id === 'tj-nova-etiqueta' && e.key === 'Enter') {
    const t = e.target.value.trim();
    const j = achar(abertoId);
    if (!t || !j) return;
    e.target.value = '';
    if (!(j.etiquetas || []).includes(t)) await salvarJogo(j.id, { etiquetas: [...(j.etiquetas || []), t] });
  }
});

// Anotações salvam sozinhas, pouco depois de parar de digitar.
let tNota;
$('#tj-nota').addEventListener('input', e => {
  clearTimeout(tNota);
  const id = abertoId, v = e.target.value;
  tNota = setTimeout(() => { if (id) window.api.salvarJogo(id, { nota: v }).then(d => { dados = d; }); }, 500);
});

// Tempo jogado atualizado pelo programa enquanto o jogo está aberto.
// ---------- Controle (Gamepad) ----------
// Setas / analógico esquerdo: mover. A: abrir. B: voltar. X: jogar. Y: favoritar. LB/RB: trocar filtro.
const pad = { ativo: false, estado: {}, ultimo: {} };
function escopo() {
  const dlg = document.querySelector('dialog[open]');
  if (dlg) return dlg;
  if ($('#aparencia').classList.contains('aberta')) return $('#aparencia');
  if (!$('#visor').hidden) return $('#visor');
  if (abertoId) return $('#tela-jogo');
  if (lojaAberta) return $('#tela-loja');
  return document.body;
}
function focaveis() {
  const sel = '.jogo,.item,button:not([hidden]),select,input[type=checkbox],input[type=range],input[type=search],textarea';
  return [...escopo().querySelectorAll(sel)].filter(e => !e.disabled && !e.closest('[inert]') && !e.closest('[hidden]') && e.getClientRects().length && e.id !== 'g-fechar' && e.id !== 'a-fechar' || (e.classList && (e.id === 'g-fechar' || e.id === 'a-fechar') && e.getClientRects().length));
}
function moverFoco(dx, dy) {
  const lista = focaveis();
  const atual = lista.includes(document.activeElement) ? document.activeElement : null;
  if (!atual) { const p = lista.find(e => e.classList.contains('jogo')) || lista[0]; if (p) p.focus(); return; }
  const a = atual.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let melhor = null, nota = Infinity;
  for (const c of lista) {
    if (c === atual) continue;
    const r = c.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ddx = cx - ax, ddy = cy - ay;
    const along = dx ? ddx * dx : ddy * dy, across = dx ? Math.abs(ddy) : Math.abs(ddx);
    if (along <= 4) continue;
    const n = along + across * 2.2;
    if (n < nota) { nota = n; melhor = c; }
  }
  if (melhor) { melhor.focus(); melhor.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
function jogoEmFoco() {
  const f = document.activeElement && document.activeElement.closest && document.activeElement.closest('.jogo');
  return f ? f.dataset.id : abertoId;
}
function mudarFiltro(passo) {
  const itens = [...document.querySelectorAll('#menu .item')];
  if (!itens.length) return;
  let i = itens.findIndex(x => x.dataset.filtro === filtro);
  i = (i + passo + itens.length) % itens.length;
  filtro = itens[i].dataset.filtro; pedirEntrada = true; desenharTudo();
  const primeiro = document.querySelector('#grade .jogo'); if (primeiro) primeiro.focus();
}
function acao(nome) {
  const el = document.activeElement;
  if (nome === 'a') { if (el && el !== document.body) el.click(); else moverFoco(0, 0); }
  else if (nome === 'b') {
    const dlg = document.querySelector('dialog[open]');
    if (dlg) dlg.close(); else if ($('#aparencia').classList.contains('aberta')) fecharGaveta(); else if (abertoId) fecharJogo();
  }
  else if (nome === 'x') { const id = jogoEmFoco(); if (id) window.api.jogar(id).then(d => { dados = d; desenharTudo(); }); }
  else if (nome === 'y') { const j = achar(jogoEmFoco()); if (j) salvarJogo(j.id, { favorito: !j.favorito }); }
  else if (nome === 'lb' || nome === 'rb') { if (escopo() === document.body) mudarFiltro(nome === 'lb' ? -1 : 1); }
}
function ajustarSlider(el, passo) {
  el.value = Number(el.value) + passo * Number(el.step || 1);
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
}
function lerControle(agora) {
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(g => g && g.connected);
  if (gp) {
    const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const ent = {
      esq: b(14) || ax < -0.55, dir: b(15) || ax > 0.55, cima: b(12) || ay < -0.55, baixo: b(13) || ay > 0.55,
      a: b(0), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5),
    };
    const algum = Object.values(ent).some(Boolean);
    if (algum && !document.body.classList.contains('modo-controle')) { document.body.classList.add('modo-controle'); $('#dicas').hidden = false; }
    for (const k of Object.keys(ent)) {
      const antes = pad.estado[k]; pad.estado[k] = ent[k];
      if (!ent[k]) { pad.ultimo[k] = 0; continue; }
      const direcao = ['esq', 'dir', 'cima', 'baixo'].includes(k);
      const espera = !antes ? 0 : (direcao ? (pad.ultimo[k + 'r'] ? 110 : 340) : Infinity);
      if (!antes || agora - pad.ultimo[k] >= espera) {
        if (antes && direcao) pad.ultimo[k + 'r'] = true; else pad.ultimo[k + 'r'] = false;
        pad.ultimo[k] = agora;
        if (k === 'esq' || k === 'dir') { const a = document.activeElement; if (a && a.type === 'range') ajustarSlider(a, k === 'dir' ? 1 : -1); else moverFoco(k === 'dir' ? 1 : -1, 0); }
        else if (k === 'cima') moverFoco(0, -1);
        else if (k === 'baixo') moverFoco(0, 1);
        else acao(k);
      }
    }
  }
  requestAnimationFrame(lerControle);
}
window.addEventListener('gamepadconnected', () => { if (!pad.ativo) { pad.ativo = true; requestAnimationFrame(lerControle); } });
window.addEventListener('gamepaddisconnected', () => { if (![...navigator.getGamepads()].some(g => g)) { document.body.classList.remove('modo-controle'); $('#dicas').hidden = true; } });
document.addEventListener('mousemove', () => { if (document.body.classList.contains('modo-controle')) { document.body.classList.remove('modo-controle'); $('#dicas').hidden = true; } });
// O destaque do topo também acompanha o foco (teclado e controle).
$('#grade').addEventListener('focusin', e => {
  const jogo = e.target.closest('.jogo');
  if (jogo && jogo.dataset.id !== focoId) { focoId = jogo.dataset.id; desenharDestaque(); }
});

let tAviso;
window.api.aoAvisar(m => {
  const a = $('#aviso'); a.textContent = m; a.hidden = false;
  clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, 7000);
});
window.api.aoMudar(d => { dados = d; desenharDestaque(); if (abertoId) desenharJogo(); desenharGrade(); desenharMenu(); });


// ---------- Aparência ----------
const TEMAS = {
  'aurora':     { nome: 'Aurora',     fundo: '#06070c', painel: '#151a2a', elevado: '#1f2538', linha: '#2b3149', texto: '#f3f2ee', suave: '#9ba1b9', acento: '#c8f560', luzes: ['#7b5cff', '#12c2b0', '#ff4fa3'] },
  'meia-noite': { nome: 'Meia-noite', fundo: '#090b11', painel: '#0f121b', elevado: '#161a26', linha: '#202637', texto: '#ece9e2', suave: '#8d93a8', acento: '#4d7cff', luzes: ['#3d5bff', '#7a3cff', '#00a3ff'] },
  'carvao':     { nome: 'Carvão',     fundo: '#0e0e10', painel: '#151517', elevado: '#1e1e21', linha: '#2a2a2e', texto: '#efede8', suave: '#9a9aa2', acento: '#ffb020', luzes: ['#ff9a1f', '#ff4d4d', '#6b5cff'] },
  'floresta':   { nome: 'Floresta',   fundo: '#08100c', painel: '#0d1812', elevado: '#14231b', linha: '#1e3328', texto: '#e8efe9', suave: '#85a090', acento: '#3ddc97', luzes: ['#2fd38a', '#0fa3a3', '#a3e635'] },
  'brasa':      { nome: 'Brasa',      fundo: '#110a0b', painel: '#1a1011', elevado: '#241618', linha: '#3a2326', texto: '#f1e9e6', suave: '#a58f8b', acento: '#ff5d4a', luzes: ['#ff5d4a', '#ff2e7e', '#ffb020'] },
  'claro':      { nome: 'Claro',      fundo: '#f2f0eb', painel: '#ffffff', elevado: '#ebe8e1', linha: '#d9d5cb', texto: '#1b1d26', suave: '#6a6e80', acento: '#3b5bdb', luzes: ['#a5b4fc', '#f9a8d4', '#5eead4'] },
};
const FONTES = {
  padrao:  { nome: 'Padrão',  titulo: '"Bahnschrift","Segoe UI",sans-serif', corpo: '"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif' },
  limpa:   { nome: 'Limpa',   titulo: '"Segoe UI Variable Display","Segoe UI",sans-serif', corpo: '"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif' },
  classica:{ nome: 'Clássica',titulo: 'Georgia,"Times New Roman",serif', corpo: '"Segoe UI",system-ui,sans-serif' },
  tecnica: { nome: 'Técnica', titulo: 'Consolas,"Cascadia Mono",monospace', corpo: 'Consolas,"Cascadia Mono",monospace' },
};
const CANTOS = { retos: ['Retos', '4px'], suaves: ['Suaves', '14px'], redondos: ['Redondos', '24px'] };
const MOVIMENTOS = { vivo: 'Em movimento', parado: 'Paradas' };
const LAYOUTS = { vitrine: 'Vitrine', lista: 'Lista', prateleiras: 'Prateleiras' };
const FAIXAS = { arte: 'Arte do jogo', lisa: 'Só cor' };

function visual() {
  const v = (dados.config && dados.config.visual) || {};
  return {
    tema: TEMAS[v.tema] ? v.tema : 'aurora',
    movimento: MOVIMENTOS[v.movimento] ? v.movimento : 'vivo',
    acento: v.acento || null,
    fonte: FONTES[v.fonte] ? v.fonte : 'padrao',
    cantos: CANTOS[v.cantos] ? v.cantos : 'suaves',
    tamanho: v.tamanho || 170,
    layout: LAYOUTS[v.layout] ? v.layout : 'vitrine',
    faixa: FAIXAS[v.faixa] ? v.faixa : 'arte',
    fundoImagem: v.fundoImagem || null,
  };
}
function textoSobre(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  if (isNaN(n)) return '#ffffff';
  const l = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.62 ? '#0a0c12' : '#ffffff';
}
function aplicarVisual() {
  const v = visual(), tm = TEMAS[v.tema], r = document.documentElement.style;
  for (const k of ['fundo', 'painel', 'elevado', 'linha', 'texto', 'suave']) r.setProperty('--' + k, tm[k]);
  const ac = v.acento || tm.acento;
  r.setProperty('--acento', ac);
  r.setProperty('--acento-texto', textoSobre(ac));
  tm.luzes.forEach((c, i) => r.setProperty('--b' + (i + 1), c));
  document.body.className = document.body.className.replace(/\btema-\S+/g, '').trim();
  document.body.classList.add('tema-' + v.tema);
  document.body.classList.toggle('fundo-parado', v.movimento === 'parado');
  corBotoes = tm.texto; pintarBotoes(botoesVisiveis ? 1 : 0);
  r.setProperty('--titulo', FONTES[v.fonte].titulo);
  r.setProperty('--corpo', FONTES[v.fonte].corpo);
  r.setProperty('--raio', CANTOS[v.cantos][1]);
  r.setProperty('--tam', v.tamanho + 'px');
  document.body.classList.toggle('tem-imagem', !!v.fundoImagem);
  document.body.style.backgroundImage = v.fundoImagem ? `url("${url(v.fundoImagem)}")` : '';
}
function opcoes(idEl, mapa, atual, chave, nomeDe) {
  const c = $(idEl); c.replaceChildren();
  for (const k of Object.keys(mapa)) {
    const b = el('button', 'opcao' + (k === atual ? ' on' : ''), nomeDe(mapa[k]));
    b.dataset.chave = chave; b.dataset.valor = k;
    c.append(b);
  }
}
function desenharAparencia() {
  const v = visual();
  const c = $('#a-temas'); c.replaceChildren();
  for (const [k, tm] of Object.entries(TEMAS)) {
    const b = el('button', 'tema' + (k === v.tema ? ' on' : ''));
    b.dataset.chave = 'tema'; b.dataset.valor = k;
    const i = el('i'); i.style.background = `linear-gradient(90deg,${tm.fundo} 50%,${tm.acento} 50%)`;
    b.append(i, el('span', '', tm.nome));
    c.append(b);
  }
  $('#a-acento').value = v.acento || TEMAS[v.tema].acento;
  opcoes('#a-layout', LAYOUTS, v.layout, 'layout', x => x);
  opcoes('#a-movimento', MOVIMENTOS, v.movimento, 'movimento', x => x);
  opcoes('#a-fonte', FONTES, v.fonte, 'fonte', x => x.nome);
  opcoes('#a-cantos', CANTOS, v.cantos, 'cantos', x => x[0]);
  opcoes('#a-faixa', FAIXAS, v.faixa, 'faixa', x => x);
  $('#a-tamanho').value = v.tamanho;
}
async function mudarVisual(patch) {
  dados = await window.api.salvarVisual(patch);
  if ('layout' in patch) pedirEntrada = true;
  aplicarVisual(); desenharAparencia(); desenharTudo();
}
function abrirAparencia() {
  desenharAparencia();
  $('#veu').hidden = false;
  requestAnimationFrame(() => { $('#veu').classList.add('aberto'); $('#aparencia').classList.add('aberta'); });
  $('#aparencia').setAttribute('aria-hidden', 'false');
  prenderFoco($('#aparencia'));
}
$('#abrir-aparencia').addEventListener('click', abrirAparencia);
$('#a-fechar').addEventListener('click', fecharGaveta);
$('#aparencia').addEventListener('click', e => {
  const o = e.target.closest('[data-chave]');
  if (o) { const p = { [o.dataset.chave]: o.dataset.valor }; if (o.dataset.chave === 'tema') p.acento = null; mudarVisual(p); }
});
$('#a-acento').addEventListener('input', e => { document.documentElement.style.setProperty('--acento', e.target.value); });
$('#a-acento').addEventListener('change', e => mudarVisual({ acento: e.target.value }));
$('#a-acento-tema').addEventListener('click', () => mudarVisual({ acento: null }));
$('#a-tamanho').addEventListener('input', e => document.documentElement.style.setProperty('--tam', e.target.value + 'px'));
$('#a-tamanho').addEventListener('change', e => mudarVisual({ tamanho: Number(e.target.value) }));
$('#a-img').addEventListener('click', async () => { dados = await window.api.imagemFundo(); aplicarVisual(); });
$('#a-img-sem').addEventListener('click', () => mudarVisual({ fundoImagem: null }));
$('#a-exportar').addEventListener('click', () => window.api.exportarVisual());
$('#a-importar').addEventListener('click', async () => { dados = await window.api.importarVisual(); aplicarVisual(); desenharAparencia(); desenharTudo(); });
$('#a-padrao').addEventListener('click', async () => { if (confirm('Voltar o visual ao padrão? Seus jogos e anotações não mudam.')) { dados = await window.api.resetarVisual(); aplicarVisual(); desenharAparencia(); desenharTudo(); } });

async function carregar() {
  $('#atualizar').classList.add('girando');
  dados = await window.api.carregar();
  aplicarVisual();
  pedirEntrada = true;
  desenharTudo();
  $('#atualizar').classList.remove('girando');
}
$('#config').addEventListener('click', async () => {
  abaCfg('geral');
  $('#cfg-versao').textContent = 'Ludoteca versão ' + await window.api.versao();
  $('#cfg-inicio').checked = await window.api.lerInicio();
  $('#cfg-abertura').checked = await window.api.lerAbertura();
  const tec = await window.api.lerTeclado();
  $('#cfg-teclado').checked = tec.ativo; $('#cfg-tecla').textContent = nomeTecla(tec.tecla); $('#cfg-tecla').dataset.tecla = tec.tecla; $('#cfg-tecla-msg').textContent = '';
  const ctl = await window.api.lerControle();
  mostrarCustom(ctl);
  $('#cfg-controle').checked = ctl.ativo; $('#cfg-combo').value = ctl.combo;
  $('#cfg-chave').value = (dados.config && dados.config.sgdbKey) || ''; $('#cfg').showModal(); });
$('#bk-exportar').addEventListener('click', async () => { if (await window.api.exportarBackup()) alert('Backup salvo.'); });
$('#bk-importar').addEventListener('click', async () => {
  if (!confirm('Restaurar um backup substitui seus favoritos, etiquetas, coleções, anotações e visual atuais. Continuar?')) return;
  const r = await window.api.importarBackup();
  if (r.ok) { dados = r.dados; aplicarVisual(); desenharTudo(); $('#cfg').close(); alert('Backup restaurado.'); }
  else alert('Não consegui ler esse arquivo. Escolha um backup salvo por este programa.');
});
$('#cfg-abertura').addEventListener('change', async e => { e.target.checked = await window.api.salvarAbertura(e.target.checked); });
$('#cfg-inicio').addEventListener('change', async e => { e.target.checked = await window.api.salvarInicio(e.target.checked); });
// ---------- Atalho do teclado ----------
const nomeTecla = a => a.replace(/Control/g, 'Ctrl').replace(/Super/g, 'Win').replace(/\+/g, ' + ');
function aceleradorDe(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('Control'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push('Super');
  const c = e.code; let k = null;
  if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
  else if (/^Digit\d$/.test(c)) k = c.slice(5);
  else if (/^F\d{1,2}$/.test(c)) k = c;
  else k = { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert' }[c] || null;
  return { mods, k };
}
async function salvarTecladoUI(tecla) {
  const msg = $('#cfg-tecla-msg');
  const r = await window.api.salvarTeclado({ ativo: $('#cfg-teclado').checked, tecla });
  $('#cfg-teclado').checked = r.ativo;
  $('#cfg-tecla').textContent = nomeTecla(r.tecla); $('#cfg-tecla').dataset.tecla = r.tecla;
  msg.textContent = r.ok ? (r.ativo ? 'Ligado.' : '') : 'Essa combinação já é usada por outro programa. Escolha outra.';
}
$('#cfg-teclado').addEventListener('change', () => salvarTecladoUI($('#cfg-tecla').dataset.tecla || 'Control+Alt+J'));
$('#cfg-tecla').addEventListener('click', () => {
  const b = $('#cfg-tecla'), msg = $('#cfg-tecla-msg'), antes = b.textContent;
  b.textContent = 'Aperte a combinação…'; msg.textContent = 'Use Ctrl, Alt ou Shift mais uma tecla. Esc cancela.';
  const ouvir = async e => {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { fim(); b.textContent = antes; msg.textContent = ''; return; }
    const { mods, k } = aceleradorDe(e);
    if (!k) return; // só apertou Ctrl/Alt/Shift; espera a tecla
    if (!mods.length) { msg.textContent = 'Inclua Ctrl, Alt ou Shift na combinação.'; return; }
    fim();
    const tecla = [...mods, k].join('+');
    $('#cfg-teclado').checked = true;
    await salvarTecladoUI(tecla);
  };
  const fim = () => document.removeEventListener('keydown', ouvir, true);
  document.addEventListener('keydown', ouvir, true);
});
$('#cfg-controle').addEventListener('change', salvarControleUI);
$('#cfg-combo').addEventListener('change', salvarControleUI);
function mostrarCustom(c) {
  const o = $('#opt-custom');
  o.hidden = !c.nomeCustom;
  o.textContent = c.nomeCustom ? `Meu atalho: ${c.nomeCustom}` : 'Meu atalho';
}
$('#cfg-gravar').addEventListener('click', async () => {
  const b = $('#cfg-gravar'), msg = $('#cfg-gravar-msg');
  b.disabled = true; msg.textContent = 'Agora segure 2 ou mais botões do controle por meio segundo e solte (20 s)…';
  const r = await window.api.gravarControle();
  b.disabled = false;
  if (!r.ok) { msg.textContent = r.motivo === 'nada' ? 'Não detectei nenhum botão. Tente de novo.' : 'Use pelo menos 2 botões juntos.'; return; }
  const c = await window.api.salvarControle({ ativo: true, combo: 'custom', mascara: r.mascara });
  $('#cfg-controle').checked = c.ativo;
  mostrarCustom({ nomeCustom: r.nomes });
  $('#cfg-combo').value = 'custom';
  msg.textContent = `Gravado: ${r.nomes}. Segure por 1 segundo para abrir.`;
});
async function salvarControleUI() {
  const c = await window.api.salvarControle({ ativo: $('#cfg-controle').checked, combo: $('#cfg-combo').value });
  $('#cfg-controle').checked = c.ativo; $('#cfg-combo').value = c.combo;
}
// ---------- Abas das configurações ----------
function abaCfg(nome) {
  if (nome === 'contas') abrirContas();
  if (nome === 'atualizacoes') abrirAtualizacoes();
  document.querySelectorAll('#cfg .aba').forEach(b => { const on = b.dataset.aba === nome; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  document.querySelectorAll('#cfg [data-painel]').forEach(p => { p.hidden = p.dataset.painel !== nome; });
}
$('#cfg').addEventListener('click', e => { const b = e.target.closest('.aba'); if (b) abaCfg(b.dataset.aba); });
$('#cfg .cfg-abas').addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const abas = [...document.querySelectorAll('#cfg .aba')];
  const i = abas.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  const prox = abas[(i + (e.key === 'ArrowDown' ? 1 : -1) + abas.length) % abas.length];
  prox.focus(); abaCfg(prox.dataset.aba);
});
// ---------- Atualizações ----------
const dataLonga = ts => ts ? new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '';
async function abrirAtualizacoes() {
  const i = await window.api.infoAtualizacao();
  $('#up-versao').textContent = 'versão ' + i.versao;
  $('#up-data').textContent = i.data ? 'Versão de ' + dataLonga(i.data) : '';
}
const MSG_UP = {
  'sem-versao': 'Ainda não há uma versão publicada no GitHub (ou o repositório é privado, e então o programa não consegue ver). Nada para atualizar por enquanto.',
  'limite': 'O GitHub pediu para esperar um pouco. Tente de novo em alguns minutos.',
  'erro': 'Não consegui falar com o GitHub. Veja sua internet e tente de novo.',
  'sem-instalador': 'Existe uma versão nova, mas ela não tem o instalador anexado ainda.'
};
$('#up-verificar').addEventListener('click', async () => {
  const bt = $('#up-verificar'), st = $('#up-estado'), selo = $('#up-selo');
  bt.disabled = true; bt.textContent = 'Verificando…';
  $('#up-nova').hidden = true; $('#up-instalar').hidden = true; selo.hidden = true;
  const r = await window.api.verificarAtualizacao();
  bt.disabled = false; bt.textContent = 'Verificar atualizações';
  const agora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (r.estado === 'atual') { st.textContent = `Você está com a versão mais recente. Verificado às ${agora}.`; selo.textContent = 'Em dia'; selo.className = 'up-selo'; selo.hidden = false; return; }
  if (r.estado === 'nova' || r.estado === 'sem-instalador') {
    $('#up-nova').hidden = false;
    $('#up-nova-versao').textContent = 'Versão ' + r.versao + ' disponível';
    $('#up-nova-data').textContent = [dataLonga(r.data), r.tamanho ? (r.tamanho / 1048576).toFixed(0) + ' MB' : ''].filter(Boolean).join(' · ');
    $('#up-notas').textContent = r.notas || 'Sem notas para esta versão.';
    selo.textContent = 'Nova versão'; selo.className = 'up-selo aviso'; selo.hidden = false;
    st.textContent = r.estado === 'nova' ? '' : MSG_UP['sem-instalador'];
    $('#up-instalar').hidden = r.estado !== 'nova';
    return;
  }
  st.textContent = MSG_UP[r.estado] || MSG_UP.erro;
});
$('#up-instalar').addEventListener('click', async () => {
  const bt = $('#up-instalar'), barra = $('#up-barra');
  bt.disabled = true; bt.textContent = 'Baixando…'; barra.hidden = false;
  const r = await window.api.instalarAtualizacao();
  if (!r.ok) { bt.disabled = false; bt.textContent = 'Atualizar agora'; barra.hidden = true; $('#up-estado').textContent = r.motivo; return; }
  bt.textContent = 'Instalando… o programa vai reabrir';
});
window.api.aoProgresso(p => { $('#up-barra i').style.width = Math.round(Math.min(p, 1) * 100) + '%'; });
$('#cfg-aparencia').addEventListener('click', () => { $('#cfg').close(); abrirAparencia(); });
$('#cfg-fechar').addEventListener('click', () => $('#cfg').close());
$('#cfg-salvar').addEventListener('click', async () => { dados = await window.api.salvarConfig({ sgdbKey: $('#cfg-chave').value }); $('#cfg').close(); desenharTudo(); });
$('#cfg-buscar').addEventListener('click', async () => { dados = await window.api.buscarCapas(); $('#cfg').close(); desenharTudo(); });
carregar();


// ---------- Filtro de instalação e aviso da Steam ----------
$('#seg-inst').addEventListener('click', e => {
  const b = e.target.closest('[data-inst]'); if (!b) return;
  vistaInst = b.dataset.inst; localStorage.setItem('vistaInst', vistaInst); desenharTudo();
});
$('#aviso-steam-x').addEventListener('click', () => { localStorage.setItem('avisoSteam', 'fechado'); desenharTudo(); });
$('#aviso-steam-ir').addEventListener('click', () => { $('#config').click(); abaCfg('contas'); });

// ---------- Explorar ----------
let exCarregado = false, exDados = null, exAba = 'top_sellers', exBusca = '', exTimer = null;
const donos = () => new Set(dados.jogos.map(j => String(j.steamAppId || '')).filter(Boolean));
const nomesDonos = () => new Set(dados.jogos.map(j => j.nome.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')));
function tenho(c) {
  if (c.loja === 'Steam' && donos().has(String(c.id))) return true;
  return nomesDonos().has(String(c.nome || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
}
function recomendar(itens) {
  const peso = {};
  for (const j of dados.jogos) { const w = Math.sqrt(tempoDe(j) / 3600 + 1); for (const g of (j.generos || [])) peso[g] = (peso[g] || 0) + w; }
  const total = Object.values(peso).reduce((s, x) => s + x, 0) || 1;
  return itens.map(c => {
    const gs = (c.generos || []).filter(g => peso[g]);
    return { c, pts: gs.reduce((s, g) => s + peso[g] / total, 0), gs: gs.sort((x, y) => peso[y] - peso[x]).slice(0, 2) };
  }).filter(x => x.pts > 0).sort((x, y) => y.pts - x.pts).slice(0, 12);
}
function cartaoEx(c, motivo) {
  const b = el('button', 'ex-card');
  b._item = c;
  if (c.loja === 'Steam') b.dataset.steam = c.id;
  else if (c.loja === 'GOG') b.dataset.gog = c.url;
  else if (c.loja === 'Epic') b.dataset.epic = c.slug;
  const img = el('div', 'ex-img');
  img.style.backgroundImage = [c.imagem, c.reserva].filter(Boolean).map(u => `url("${u}")`).join(', ');
  img.append(el('span', 'ex-loja', c.loja));
  if (c.desconto) img.append(el('span', 'ex-desc', '-' + c.desconto + '%'));
  if (tenho(c)) img.append(el('span', 'ex-tenho', 'Na sua biblioteca'));
  const info = el('div', 'ex-info');
  info.append(el('b', '', c.nome));
  if (motivo) info.append(el('span', 'sem ex-motivo', 'Porque você joga ' + motivo.join(' e ')));
  else if ((c.generos || []).length) info.append(el('span', 'sem', c.generos.slice(0, 3).join(' · ')));
  const pr = el('div', 'ex-preco'), v = el('span');
  if (c.original) v.append(el('s', '', c.original));
  v.append(c.preco || c.lancamento || 'Ver preço na loja');
  pr.append(v, el('span', 'ir', 'Ver jogo →'));
  info.append(pr);
  b.append(img, info);
  return b;
}
function secaoEx(titulo, sub, cards, extra) {
  if (!cards.length && !extra) return null;
  const s = el('section', 'ex-sec');
  s.append(el('h2', '', titulo)); if (sub) s.append(el('p', 'sem', sub));
  if (extra) s.append(extra);
  const g = el('div', 'ex-grade'); g.append(...cards); s.append(g);
  if (!cards.length) s.append(el('p', 'sem', 'Nada nesta lista agora.'));
  return s;
}
function desenharExplorar() {
  if (exBusca) return;
  const corpo = $('#ex-corpo'); corpo.replaceChildren();
  if (!exDados) { corpo.append(el('p', 'sem', 'Não consegui buscar os jogos agora. Veja sua internet e toque em "Atualizar lista".')); return; }
  const novos = exDados.itens.filter(c => !tenho(c));
  const rec = recomendar(novos.filter(c => c.loja === 'Steam'));
  const usados = new Set(rec.map(x => x.c.id));
  const partes = [];
  partes.push(secaoEx('Recomendados para você', 'Escolhidos pelos tipos de jogo que você mais joga.', rec.map(x => cartaoEx(x.c, x.gs))));
  // Destaques das lojas: 24 jogos, trocando a lista pelos botões.
  const chips = el('div', 'ex-chips');
  for (const [k, nome] of Object.entries(exDados.listas)) {
    const b = el('button', k === exAba ? 'on' : '', nome); b.dataset.exaba = k; chips.append(b);
  }
  const dest = novos.filter(c => c.listas.includes(exAba) && !usados.has(c.id)).slice(0, 24);
  partes.push(secaoEx('Destaques das lojas', 'Para achar qualquer outro jogo, use a busca acima.', dest.map(c => cartaoEx(c)), chips));
  if (exDados.epic && exDados.epic.length) {
    partes.push(secaoEx('Grátis agora na Epic', 'Resgate na conta da Epic enquanto durar a oferta.',
      exDados.epic.map(e => cartaoEx({ loja: 'Epic', slug: e.slug, nome: e.nome, imagem: e.imagem, preco: 'Grátis até ' + new Date(e.ate).toLocaleDateString('pt-BR'), generos: [] }))));
  }
  corpo.append(...partes.filter(Boolean));
  $('#ex-sub').textContent = 'Jogos da Steam, GOG e Epic. Atualizado ' + quando(exDados.quando) + ' às ' + new Date(exDados.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.';
}
async function carregarExplorar(forcar) {
  exCarregado = true;
  $('#ex-atualizar').classList.add('girando');
  if (!exBusca) $('#ex-corpo').replaceChildren(el('p', 'sem', 'Buscando jogos…'));
  exDados = await window.api.explorar(forcar);
  $('#ex-atualizar').classList.remove('girando');
  desenharExplorar();
}
async function buscarExplorar(q) {
  exBusca = q;
  $('#ex-epic').hidden = !q;
  if (!q) { desenharExplorar(); return; }
  const corpo = $('#ex-corpo');
  corpo.replaceChildren(el('p', 'sem', `Procurando "${q}" na Steam e na GOG…`));
  const r = await window.api.buscarLojas(q);
  if (exBusca !== q) return; // o Pedro já digitou outra coisa
  corpo.replaceChildren();
  const sec = secaoEx(`Resultados para "${q}"`, r.length ? `${r.length} ${r.length === 1 ? 'jogo encontrado' : 'jogos encontrados'}. Para a Epic, toque em "Procurar na Epic".` : '', r.map(c => cartaoEx(c)));
  if (sec) corpo.append(sec);
  if (!r.length) corpo.append(el('p', 'sem', 'Nenhum jogo encontrado na Steam nem na GOG. Confira o nome ou tente na Epic.'));
}
$('#ex-q').addEventListener('input', e => {
  clearTimeout(exTimer);
  const q = e.target.value.trim();
  exTimer = setTimeout(() => buscarExplorar(q.length >= 2 ? q : ''), 450);
});
$('#ex-q').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(exTimer); buscarExplorar(e.target.value.trim()); } });
$('#ex-epic').addEventListener('click', () => window.api.abrirLojaExplorar({ epicBusca: exBusca }));
$('#ex-atualizar').addEventListener('click', () => carregarExplorar(true));
$('#ex-corpo').addEventListener('click', e => {
  const t = e.target.closest('[data-exaba]');
  if (t) { exAba = t.dataset.exaba; desenharExplorar(); return; }
  const c = e.target.closest('.ex-card'); if (!c || !c._item) return;
  abrirLojaJogo(c._item);
});

// ---------- Contas conectadas ----------
const VISUAL_CONTAS = {
  steam: { cor: '#1b6fa8', s: 'S', nota: 'Traz todos os jogos da conta, até os não instalados, com o tempo jogado.' },
  gog: { cor: '#7c3aed', s: 'G', nota: 'Traz todos os jogos da conta GOG, até os não instalados.' },
  epic: { cor: '#2b2b2f', s: 'E', nota: 'Traz todos os jogos da conta Epic, até os não instalados e os resgatados de graça.' },
  xbox: { cor: '#2e8b57', s: 'X', nota: 'Traz os jogos que você já jogou na conta Xbox (inclui Game Pass), marcando os instalados neste PC.' },
  amazon: { cor: '#f08a00', s: 'A', nota: 'Traz todos os jogos da conta Amazon, incluindo os resgatados no Prime Gaming.' },
  ea: { cor: '#e5484d', s: 'EA', nota: 'Entrar deixa a conta salva para abrir a sua conta EA. Os jogos instalados já aparecem sozinhos.' },
  ubisoft: { cor: '#2f6fe4', s: 'U', nota: 'Entrar deixa a conta salva para abrir a sua conta Ubisoft. Os jogos instalados já aparecem sozinhos.' }
};
async function abrirContas() {
  const info = await window.api.lerContas();
  const lista = $('#ct-lista'); lista.replaceChildren();
  for (const [k, c] of Object.entries(info)) {
    const v = VISUAL_CONTAS[k];
    const card = el('div', 'ct-card'), topo = el('div', 'ct-topo'), nm = el('div', 'ct-nome');
    const ico = el('div', 'ct-ico', v.s); ico.style.background = v.cor;
    const logo = LOGOS_LOJA[{ steam: 'Steam', gog: 'GOG', epic: 'Epic', xbox: 'Xbox', amazon: 'Amazon', ea: 'EA', ubisoft: 'Ubisoft' }[k]];
    if (logo) ico.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${logo}"/></svg>`;
    nm.append(el('b', '', c.nome));
    let sub = c.total ? `${c.total} ${c.total === 1 ? 'jogo' : 'jogos'} na Ludoteca, ${c.instalados} instalados.` : 'Nenhum jogo desta loja ainda.';
    if (c.conectado && c.conta) sub = `Conta: ${c.conta}. ` + sub;
    if (c.conectado && c.quando) sub += ` Atualizada ${quando(c.quando)}.`;
    nm.append(el('span', 'sem', sub));
    const est = el('span', 'ct-estado' + (c.conectado ? ' on' : ''), c.conectado ? 'Conectada' : 'Não conectada');
    topo.append(ico, nm, est);
    const acoes = el('div', 'ct-acoes');
    const bt = (txt, cls, fn) => { const b = el('button', cls, txt); b.onclick = () => fn(b); acoes.append(b); return b; };
    const msg = el('p', 'ct-msg');
    const ocupado = (b, txt) => { acoes.querySelectorAll('button').forEach(x => x.disabled = true); b.textContent = txt; };
    const depois = async r => {
      if (r && r.ok === false && r.motivo) { msg.textContent = r.motivo; msg.className = 'ct-msg erro'; acoes.querySelectorAll('button').forEach(x => x.disabled = false); return; }
      dados = await window.api.carregar(); desenharTudo(); abrirContas();
    };
    if (!c.conectado) bt('Entrar', 'btn-jogar', async b => { ocupado(b, 'Aguardando o login…'); msg.textContent = 'Faça o login na janela que abriu.'; msg.className = 'ct-msg'; depois(await window.api.entrarConta(k)); });
    else {
      if (c.lista) bt('Atualizar jogos', 'btn-fantasma', async b => { ocupado(b, 'Atualizando…'); depois(await window.api.sincronizarConta(k)); });
      bt('Sair', 'btn-fantasma', async () => { if (!confirm(`Sair da conta ${c.nome}? Os jogos só da conta saem da lista; os instalados continuam.`)) return; await window.api.sairConta(k); depois(); });
    }
    bt('Minha conta', 'btn-fantasma', () => window.api.abrirContaWeb(k));
    bt('Abrir aplicativo', 'btn-fantasma', () => window.api.abrirLauncher(k));
    card.append(topo, el('p', 'sem ct-corpo', v.nota), acoes, msg);
    lista.append(card);
  }
}


// ---------- Ícones nos botões fixos ----------
document.querySelectorAll('[data-ico]').forEach(b => b.insertAdjacentHTML('afterbegin', svg(b.dataset.ico)));

// ---------- Dicas (nome do botão ao passar o mouse) ----------
const dica = el('div'); dica.id = 'dica'; dica.setAttribute('role', 'tooltip'); document.body.append(dica);
let dicaAlvo = null;
function mostrarDica(alvo) {
  dicaAlvo = alvo; dica.textContent = alvo.dataset.dica;
  const r = alvo.getBoundingClientRect(), d = dica.getBoundingClientRect();
  let top = r.top - d.height - 10;
  if (top < 44) top = r.bottom + 10;
  dica.style.left = Math.max(8, Math.min(innerWidth - d.width - 8, r.left + r.width / 2 - d.width / 2)) + 'px';
  dica.style.top = top + 'px';
  dica.classList.add('on');
}
function esconderDica() { dicaAlvo = null; dica.classList.remove('on'); }
document.addEventListener('mouseover', e => { const a = e.target.closest && e.target.closest('[data-dica]'); if (a && a !== dicaAlvo) mostrarDica(a); else if (!a && dicaAlvo) esconderDica(); });
document.addEventListener('focusin', e => { const a = e.target.closest && e.target.closest('[data-dica]'); if (a && a.matches(':focus-visible')) mostrarDica(a); else esconderDica(); });
document.addEventListener('scroll', esconderDica, true);
window.addEventListener('blur', esconderDica);

// ---------- Arte do jogo no fundo da janela (desfocada) ----------
let arteVez = 0;
function mostrarArte(imgs) {
  const fundo = $('#arte-fundo'), cam = fundo.querySelectorAll('i');
  const lista = (imgs || []).filter(Boolean), chave = lista.join('|');
  document.body.classList.toggle('com-arte', !!lista.length);
  if (!lista.length) { cam.forEach(c => { c.classList.remove('on'); c.dataset.chave = ''; }); fundo.classList.remove('on'); return; }
  if (cam[arteVez % 2].dataset.chave === chave) return;
  arteVez++;
  const nova = cam[arteVez % 2], velha = cam[(arteVez + 1) % 2];
  nova.style.backgroundImage = lista.map(u => `url("${url(u)}")`).join(', ');
  nova.dataset.chave = chave; velha.dataset.chave = '';
  nova.classList.add('on'); velha.classList.remove('on'); fundo.classList.add('on');
}

// ---------- Tela de cada jogo do Explorar ----------
let lojaAberta = null, lojaX = null, rolagemEx = 0;
const normal = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function donoDe(c) {
  return (c.loja === 'Steam' && dados.jogos.find(j => String(j.steamAppId || '') === String(c.id))) || dados.jogos.find(j => normal(j.nome) === normal(c.nome)) || null;
}
const camadas = l => l.filter(Boolean).map(u => `url("${url(u)}")`).join(', ');
function ehGratis(x) { return !!x.gratis || /gr[aá]tis/i.test(x.preco || ''); }
function desenharLoja(c, d) {
  const x = lojaX = { ...c, ...(d || {}) };
  const t = $('#tela-loja');
  t.style.setProperty('--h', matiz(x.nome));
  t.classList.toggle('carregando', !d);
  const artes = [...(x.arte || []), c.imagem];
  $('#tl-hero').style.backgroundImage = camadas(artes);
  mostrarArte(artes);
  $('#tl-poster').style.backgroundImage = camadas([x.capa, c.capaV, x.capaReserva, c.imagem]);
  $('#tl-loja').textContent = x.loja;
  const dono = donoDe(c);
  $('#tl-tenho').hidden = !dono;
  $('#tl-nome').textContent = x.nome;
  const meta = [x.dev, x.lancamento, (x.generos || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
  $('#tl-meta').textContent = meta; $('#tl-meta').hidden = !meta;
  $('#tl-valor').textContent = x.preco || (x.emBreve ? 'Em breve' : 'Ver preço na loja');
  $('#tl-original').textContent = x.original || '';
  $('#tl-desc').hidden = !x.desconto; $('#tl-desc').textContent = '-' + x.desconto + '%';
  const gratis = ehGratis(x);
  let rot = 'Comprar na ' + x.loja, ic = 'loja';
  if (dono) { rot = 'Abrir na biblioteca'; ic = 'biblioteca'; }
  else if (x.emBreve) rot = 'Ver na ' + x.loja;
  else if (gratis) { rot = x.loja === 'Epic' ? 'Resgatar grátis' : 'Baixar grátis'; ic = 'baixar'; }
  iconeEm($('#tl-acao'), ic, rot);
  $('#tl-web').hidden = x.loja === 'GOG' && !dono;
  $('#tl-web').dataset.dica = 'Abrir a página da ' + x.loja + ' no navegador';

  // Sobre
  const resumo = x.resumo || x.desc || '';
  $('#tl-resumo').textContent = resumo; $('#tl-resumo').hidden = !resumo;
  // Tira do texto longo os parágrafos que só repetem o resumo.
  const texto = (x.texto || '').split(/\n+/).filter(pg => !resumo || normal(pg) !== normal(resumo)).join('\n').trim();
  const tx = $('#tl-texto'); tx.textContent = texto; tx.classList.remove('aberto'); tx.hidden = !texto;
  $('#tl-mais').hidden = !texto || texto.length < 420; $('#tl-mais').textContent = 'Ler mais';
  if (!resumo && !texto) { $('#tl-resumo').hidden = false; $('#tl-resumo').textContent = d ? 'A loja não mandou a descrição deste jogo.' : 'Carregando…'; }

  // Imagens
  const gal = $('#tl-galeria'); gal.replaceChildren();
  (x.imagens || []).forEach((im, i) => {
    const b = el('button'); b.style.backgroundImage = camadas([im.mini]); b.dataset.vi = i; b.setAttribute('aria-label', `Ver imagem ${i + 1}`);
    b.style.setProperty('--i', i); gal.append(b);
  });
  $('#tl-galeria-sec').hidden = !(x.imagens || []).length;

  // Download
  const dl = $('#tl-download'); dl.replaceChildren();
  if (!d) { for (let i = 0; i < 4; i++) dl.append(el('div', 'stat esqueleto')); }
  else {
    dl.append(statCard(x.tamanho || 'Não informado', x.loja === 'Steam' ? 'espaço no disco (mínimo)' : 'tamanho do download'));
    if ((x.plataformas || []).length) dl.append(statCard(x.plataformas.join(', '), 'sistemas'));
    if (x.ptbr !== undefined) dl.append(statCard(x.ptbr ? 'Sim' : 'Não', 'em português do Brasil'));
    if (x.nota) { const s = statCard(String(x.nota), 'nota no Metacritic'); s.classList.add(x.nota >= 75 ? 'nota-boa' : x.nota >= 50 ? 'nota-media' : 'nota-baixa'); dl.append(s); }
    else if (x.avaliacoes) dl.append(statCard(x.avaliacoes.toLocaleString('pt-BR'), 'recomendações na Steam'));
    if (d.falhou) dl.append(el('p', 'sem tl-aviso', 'Não consegui buscar todos os detalhes agora. Veja sua internet.'));
  }
  const rq = $('#tl-req'); rq.replaceChildren();
  for (const [k, v] of (x.req || [])) rq.append(el('dt', '', k), el('dd', '', v));
  $('#tl-req-sec').hidden = !(x.req || []).length;
  const dt = $('#tl-detalhes'); dt.replaceChildren();
  const linha = (r, v) => { if (v) dt.append(el('dt', '', r), el('dd', '', v)); };
  linha('Loja', x.loja); linha('Desenvolvedora', x.dev); linha('Distribuidora', x.editora !== x.dev ? x.editora : '');
  linha('Lançamento', x.lancamento); linha('Gêneros', (x.generos || []).join(', '));
  linha('Classificação', x.idade ? x.idade + ' anos' : ''); linha('Controle', x.controle ? 'Suporte completo' : '');
}
async function abrirLojaJogo(c) {
  esconderDica();
  rolagemEx = $('#explorar').scrollTop;
  lojaAberta = c;
  $('#explorar').hidden = true;
  const t = $('#tela-loja'); t.hidden = false; t.scrollTop = 0;
  desenharLoja(c, null);
  if (document.body.classList.contains('modo-controle')) $('#tl-acao').focus({ preventScroll: true });
  const d = c.loja === 'Epic' ? null : await window.api.detalheLoja({ loja: c.loja, id: c.id });
  if (lojaAberta !== c) return;
  desenharLoja(c, d || { falhou: c.loja !== 'Epic' });
}
function fecharLojaJogo(silencioso) {
  if (!lojaAberta) return;
  lojaAberta = null; lojaX = null;
  $('#tela-loja').hidden = true;
  if (silencioso) return;
  mostrarArte(null);
  aplicarVista();
  $('#explorar').scrollTop = rolagemEx;
}
const alvoLoja = c => ({ steam: c.loja === 'Steam' ? c.id : undefined, epic: c.loja === 'Epic' ? c.slug : undefined, gog: c.loja === 'GOG' ? c.url : undefined });
$('#tl-voltar').addEventListener('click', () => fecharLojaJogo());
$('#tl-acao').addEventListener('click', () => {
  const c = lojaAberta, x = lojaX; if (!c) return;
  const dono = donoDe(c);
  if (dono) { abrirJogo(dono.id); return; }
  window.api.abrirLojaExplorar({ ...alvoLoja(c), modo: c.loja === 'Steam' && ehGratis(x) && !x.emBreve ? 'instalar' : 'app' });
});
$('#tl-web').addEventListener('click', () => { if (lojaAberta) window.api.abrirLojaExplorar(alvoLoja(lojaAberta)); });
$('#tl-mais').addEventListener('click', () => { const t = $('#tl-texto'), ab = t.classList.toggle('aberto'); $('#tl-mais').textContent = ab ? 'Ler menos' : 'Ler mais'; });

// Visor de imagens
let visorI = 0;
function abrirVisor(i) {
  const l = (lojaX && lojaX.imagens) || []; if (!l.length) return;
  visorI = (i + l.length) % l.length;
  const img = $('#visor-img'); img.src = l[visorI].grande; img.alt = `Imagem ${visorI + 1} de ${l.length}`;
  if ($('#visor').hidden) { $('#visor').hidden = false; $('#visor-fechar').focus(); }
  else if (!semMovimento()) img.animate([{ opacity: .3, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
}
function fecharVisor() {
  $('#visor').hidden = true;
  const b = document.querySelector(`#tl-galeria [data-vi="${visorI}"]`); if (b) b.focus({ preventScroll: true });
}
$('#tl-galeria').addEventListener('click', e => { const b = e.target.closest('[data-vi]'); if (b) abrirVisor(Number(b.dataset.vi)); });
$('#visor-ant').addEventListener('click', () => abrirVisor(visorI - 1));
$('#visor-prox').addEventListener('click', () => abrirVisor(visorI + 1));
$('#visor-fechar').addEventListener('click', fecharVisor);
$('#visor').addEventListener('click', e => { if (e.target.id === 'visor') fecharVisor(); });
document.addEventListener('keydown', e => {
  if ($('#visor').hidden) return;
  if (e.key === 'ArrowLeft') abrirVisor(visorI - 1);
  else if (e.key === 'ArrowRight') abrirVisor(visorI + 1);
});


// ---------- Buscar capa e fundo pelo nome ----------
let dcJogo = null, dcTimer = null;
function abrirBuscaCapa(j) {
  dcJogo = j.id;
  $('#dc-q').value = j.nome;
  $('#dlg-capa').showModal();
  $('#dc-q').select();
  pesquisarCapa(j.nome);
}
async function pesquisarCapa(q) {
  const lista = $('#dc-lista');
  if (q.trim().length < 2) { lista.replaceChildren(); return; }
  lista.replaceChildren(el('p', 'sem', 'Procurando…'));
  const r = await window.api.pesquisarCapa(q);
  if ($('#dc-q').value.trim() !== q.trim()) return;
  lista.replaceChildren();
  if (!r.length) { lista.append(el('p', 'sem', 'Nada encontrado com esse nome. Tente escrever de outro jeito, ou use "Capa do PC" para escolher uma imagem sua.')); return; }
  for (const it of r) {
    const b = el('button', 'dc-item'); b.dataset.app = it.id;
    const im = el('i'); im.style.backgroundImage = `url("${url(it.imagem)}")`;
    b.append(im, el('span', '', it.nome)); lista.append(b);
  }
}
$('#dc-q').addEventListener('input', e => { clearTimeout(dcTimer); const q = e.target.value; dcTimer = setTimeout(() => pesquisarCapa(q), 400); });
$('#dc-fechar').addEventListener('click', () => $('#dlg-capa').close());
$('#dc-lista').addEventListener('click', async e => {
  const b = e.target.closest('.dc-item'); if (!b || !dcJogo) return;
  $('#dc-lista').classList.add('aplicando'); b.classList.add('on');
  dados = await window.api.aplicarCapa(dcJogo, b.dataset.app);
  $('#dc-lista').classList.remove('aplicando');
  $('#dlg-capa').close();
  desenharTudo();
});

// ---------- Animação de abertura ----------
(async () => {
  const ab = $('#abertura');
  const fim = () => { if (ab.classList.contains('fim')) return; ab.classList.add('fim'); setTimeout(() => ab.remove(), 700); };
  const ligada = await window.api.lerAbertura();
  if (!ligada || semMovimento()) { fim(); return; }
  const po = ab.querySelector('.ab-poeira');
  for (let k = 0; k < 18; k++) {
    const p = el('i');
    p.style.cssText = `left:${30 + Math.random() * 40}%;top:${38 + Math.random() * 26}%;--s:${1.5 + Math.random() * 2.5}px;--d:${3.5 + Math.random() * 3}s;--a:${.6 + Math.random() * 2.5}s;--x:${(Math.random() - .5) * 60}px`;
    po.append(p);
  }
  const tocar = () => {
    ab.classList.add('tocar');
    setTimeout(() => ab.classList.add('sumir'), 4450);
    setTimeout(fim, 5050);
  };
  ['click', 'keydown'].forEach(ev => window.addEventListener(ev, fim, { once: true }));
  if (document.visibilityState === 'visible') tocar();
  else document.addEventListener('visibilitychange', function v() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', v); tocar(); } });
})();


// ---------- Botões da janela (minimizar, maximizar, fechar): só aparecem com o mouse no canto ----------
let corBotoes = '#e9e9f2', botoesVisiveis = false, alfaBotoes = 0, animBotoes = null;
function pintarBotoes(alfa) {
  alfaBotoes = alfa;
  const h = Math.round(Math.max(0, Math.min(1, alfa)) * 255).toString(16).padStart(2, '0');
  if (window.api.corJanela) window.api.corJanela(corBotoes + h);
}
function botoes(mostrar) {
  if (mostrar === botoesVisiveis) return;
  botoesVisiveis = mostrar;
  clearInterval(animBotoes);
  const alvo = mostrar ? 1 : 0, passo = mostrar ? .25 : -.2;
  animBotoes = setInterval(() => {
    const prox = alfaBotoes + passo;
    if ((mostrar && prox >= alvo) || (!mostrar && prox <= alvo)) { pintarBotoes(alvo); clearInterval(animBotoes); }
    else pintarBotoes(prox);
  }, 30);
}
const noCanto = (x, y) => x > innerWidth - 230 && y < 64;
document.addEventListener('mousemove', e => botoes(noCanto(e.clientX, e.clientY)));
// Saindo pela janela por cima dos botões: continuam visíveis; saindo por outro lado: somem.
document.documentElement.addEventListener('mouseleave', e => { if (!noCanto(e.clientX, e.clientY)) botoes(false); });
window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) botoes(false); }, 400));
pintarBotoes(0);

// ---------- Sons da interface ----------
// Tons de vidro feitos na hora (Web Audio): nenhum arquivo de som, nada baixado.
const Sons = (() => {
  let ctx = null, saida = null, ultimoPasso = 0, ultimoAlvo = null;
  const ligado = () => localStorage.getItem('sons') !== '0';
  const volume = () => Math.min(1, Math.max(0.05, (parseInt(localStorage.getItem('volumeSons') || '60', 10) || 60) / 100));
  function pronto() {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
      saida = ctx.createGain(); saida.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    saida.gain.value = volume();
    return ctx;
  }
  // uma nota curta com ataque rápido e queda suave; "brilho" soma um harmônico agudo de vidro
  function nota(freq, ini, dur, ganho, { tipo = 'sine', ate = null, brilho = 0 } = {}) {
    const c = pronto(), t = c.currentTime + ini;
    const o = c.createOscillator(), g = c.createGain();
    o.type = tipo; o.frequency.setValueAtTime(freq, t);
    if (ate) o.frequency.exponentialRampToValueAtTime(ate, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(ganho, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(saida); o.start(t); o.stop(t + dur + 0.02);
    if (brilho) nota(freq * 2.76, ini, dur * 0.6, ganho * brilho, { ate: ate ? ate * 2.76 : null });
  }
  const tocar = {
    passar: () => nota(2350, 0, 0.045, 0.05, { ate: 2550 }),
    clicar: () => { nota(990, 0, 0.11, 0.16, { ate: 820, brilho: 0.35 }); nota(1480, 0.012, 0.08, 0.06); },
    marcar: () => { nota(1320, 0, 0.06, 0.1); nota(1760, 0.045, 0.08, 0.09); },
    voltar: () => { nota(1180, 0, 0.09, 0.12, { brilho: 0.25 }); nota(880, 0.06, 0.12, 0.1); },
    jogar: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => nota(f, i * 0.055, 0.7 - i * 0.08, 0.11, { tipo: 'triangle', brilho: 0.4 }))
  };
  function som(tipo) { if (!ligado() || !document.hasFocus() || !tocar[tipo]) return; try { tocar[tipo](); } catch {} }
  const ALVOS = 'button:not(:disabled), .jogo, [role="tab"], summary, select, input[type="checkbox"], input[type="range"], a[href], .ico-btn';
  document.addEventListener('pointerover', e => {
    const a = e.target.closest && e.target.closest(ALVOS);
    if (!a || a === ultimoAlvo) return;
    ultimoAlvo = a;
    const agora = performance.now();
    if (agora - ultimoPasso < 45) return;
    ultimoPasso = agora; som('passar');
  }, true);
  document.addEventListener('pointerout', e => { if (ultimoAlvo && !ultimoAlvo.contains(e.relatedTarget)) ultimoAlvo = null; }, true);
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest(ALVOS);
    if (!a || a.id === 'cfg-som-teste') return;
    if (/^(d-jogar|tj-jogar)$/.test(a.id)) som('jogar');
    else if (/voltar|fechar/.test(a.id) || a.dataset.ico === 'fechar' || a.dataset.ico === 'voltar') som('voltar');
    else if (a.matches('input[type="checkbox"], [role="tab"]')) som('marcar');
    else som('clicar');
  }, true);
  // navegação pelo controle ou teclado também faz o "tic" ao mudar de item
  document.addEventListener('focusin', e => {
    if (!document.body.classList.contains('modo-controle')) return;
    const a = e.target.closest && e.target.closest(ALVOS);
    if (a) som('passar');
  });
  return { som, ligado, volume };
})();
$('#cfg-sons').checked = Sons.ligado();
$('#cfg-volume').value = Math.round(Sons.volume() * 100);
$('#cfg-sons').addEventListener('change', e => { localStorage.setItem('sons', e.target.checked ? '1' : '0'); if (e.target.checked) Sons.som('marcar'); });
$('#cfg-volume').addEventListener('change', e => { localStorage.setItem('volumeSons', e.target.value); Sons.som('clicar'); });
$('#cfg-som-teste').addEventListener('click', () => { const s = Sons.ligado(); localStorage.setItem('sons', '1'); Sons.som('jogar'); if (!s) localStorage.setItem('sons', '0'); });

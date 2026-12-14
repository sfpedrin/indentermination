const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage, globalShortcut, session, safeStorage } = require('electron');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { escanearTudo, tempoSteam, contaSteamLocal, bibliotecaEpic, IGNORAR } = require('./scanner');

let win;
let dados = { jogos: [], colecoes: [], config: {} };
const arquivo = () => path.join(app.getPath('userData'), 'biblioteca.json');
const dormir = ms => new Promise(r => setTimeout(r, ms));

function carregarArquivo() {
  try {
    const d = JSON.parse(fs.readFileSync(arquivo(), 'utf8').replace(/^﻿/, ''));
    return { jogos: d.jogos || [], colecoes: d.colecoes || [], config: d.config || {} };
  } catch { return { jogos: [], colecoes: [], config: {} }; }
}
function salvar() {
  fs.mkdirSync(path.dirname(arquivo()), { recursive: true });
  fs.writeFileSync(arquivo(), JSON.stringify(dados, null, 2));
}
function avisar() { if (win && !win.isDestroyed()) win.webContents.send('dados:mudou', dados); }

// Junta o que foi achado agora com o que já estava salvo, mantendo tudo que o Pedro escreveu.
function atualizar() {
  dados = carregarArquivo();
  const antigos = new Map(dados.jogos.map(j => [j.id, j]));
  const achados = escanearTudo();
  const ids = new Set(achados.map(j => j.id));
  const lista = achados.map(j => ({ ...(antigos.get(j.id) || {}), ...j, naoInstalado: false }));
  for (const j of dados.jogos) if (j.manual && !ids.has(j.id)) lista.push(j);
  // Jogos da conta da Steam que ainda não estão instalados neste PC.
  const conta = dados.config.contas && dados.config.contas.steam;
  if (conta && Array.isArray(conta.jogos)) {
    for (const g of conta.jogos) {
      const id = 'steam-' + g.appid;
      if (ids.has(id) || !g.nome || IGNORAR.test(g.nome) || /\bplaytest\b/i.test(g.nome)) continue;
      lista.push({ ...(antigos.get(id) || {}), id, nome: g.nome, loja: 'Steam', pasta: '', steamAppId: String(g.appid), naoInstalado: true,
        lancar: { tipo: 'url', alvo: 'steam://install/' + g.appid }, segundosSteam: g.min * 60, ultimaSteam: (g.ultima || 0) * 1000 });
    }
  }
  // Biblioteca da Família Steam: jogos que alguém da família compartilha com o Pedro.
  const fam = conta && Array.isArray(conta.familia) ? conta.familia : [];
  if (fam.length) {
    const daConta = new Set((conta.jogos || []).map(g => String(g.appid)));
    for (const g of fam) {
      const id = 'steam-' + g.appid;
      if (daConta.has(String(g.appid)) || !g.nome || IGNORAR.test(g.nome) || /\bplaytest\b/i.test(g.nome)) continue;
      const ja = lista.find(j => j.id === id);
      if (ja) { ja.familia = true; ja.dono = g.dono || ''; continue; } // instalado, veio da família
      lista.push({ ...(antigos.get(id) || {}), id, nome: g.nome, loja: 'Steam', pasta: '', steamAppId: String(g.appid), naoInstalado: true,
        familia: true, dono: g.dono || '', lancar: { tipo: 'url', alvo: 'steam://install/' + g.appid } });
    }
  }
  // Jogos da conta Xbox (histórico de jogos da conta, inclui Game Pass).
  const cx = dados.config.contas && dados.config.contas.xbox;
  if (cx && Array.isArray(cx.jogos)) {
    for (const g of cx.jogos) {
      const id = 'xbox-' + g.titleId;
      if (!g.nome || IGNORAR.test(g.nome)) continue;
      const antigo = antigos.get(id) || {};
      const inst = g.instalado;
      lista.push({ ...antigo, id, nome: g.nome, loja: 'Xbox', pasta: inst ? inst.pasta : '', naoInstalado: !inst,
        capa: antigo.capaPropria ? antigo.capa : (g.imagem || antigo.capa), hero: antigo.hero || g.imagem,
        descricao: antigo.descricao || g.desc || '', desenvolvedora: antigo.desenvolvedora || g.dev || '',
        ultimaConta: g.ultima || 0, gamePass: !!g.gamePass,
        lancar: inst ? { tipo: 'exe', alvo: 'C:\\Windows\\explorer.exe', args: `shell:AppsFolder\\${inst.pfn}!${inst.app}`, cwd: 'C:\\Windows' }
                     : { tipo: 'url', alvo: g.loja || 'https://www.xbox.com/pt-BR/play' } });
    }
  }
  // Jogos da conta GOG (entrando pelo site da GOG) que não estão instalados.
  const cg = dados.config.contas && dados.config.contas.gog;
  if (cg && Array.isArray(cg.jogos)) {
    for (const g of cg.jogos) {
      const id = 'gog-' + g.id;
      if (ids.has(id) || !g.nome || IGNORAR.test(g.nome)) continue;
      const antigo = antigos.get(id) || {};
      lista.push({ ...antigo, id, nome: g.nome, loja: 'GOG', pasta: '', naoInstalado: true,
        capa: antigo.capaPropria ? antigo.capa : (antigo.capa || g.imagem), hero: antigo.hero || g.imagem,
        lancar: { tipo: 'url', alvo: g.url || 'https://www.gog.com/pt/account' } });
    }
  }
  // Biblioteca da Epic: completa capas dos instalados e acrescenta os não instalados.
  const contaEpic = (dados.config.contas && dados.config.contas.epic && dados.config.contas.epic.jogos) || [];
  for (const e of [...bibliotecaEpic(), ...contaEpic]) {
    const ja = lista.find(j => j.id === e.id) || lista.find(j => j.loja === 'Epic' && j.nome.toLowerCase() === e.nome.toLowerCase());
    if (ja) {
      if (!ja.capa && !ja.capaPropria && e.capa) ja.capa = e.capa;
      if (!ja.hero && e.hero) ja.hero = e.hero;
      if (!ja.descricao && e.descricao) ja.descricao = e.descricao;
      continue;
    }
    const antigo = antigos.get(e.id) || {};
    lista.push({ ...antigo, id: e.id, nome: e.nome, loja: 'Epic', pasta: '', naoInstalado: true,
      capa: antigo.capaPropria ? antigo.capa : (e.capa || antigo.capa), hero: e.hero || antigo.hero,
      descricao: antigo.descricao || e.descricao, desenvolvedora: antigo.desenvolvedora || e.desenvolvedora,
      lancar: { tipo: 'url', alvo: `com.epicgames.launcher://apps/${e.ns}%3A${e.id.slice(5)}%3A${e.app}?action=launch&silent=true` } });
  }
  // Amazon, EA e Ubisoft: jogos da conta. Os instalados (achados nas pastas) ganham capa e texto; o resto entra como não instalado.
  const CONTAS_EXTRA = { amazon: 'Amazon', ea: 'EA', ubisoft: 'Ubisoft' };
  for (const [k, loja] of Object.entries(CONTAS_EXTRA)) {
    const cc = dados.config.contas && dados.config.contas[k];
    if (!cc || !Array.isArray(cc.jogos)) continue;
    for (const e of cc.jogos) {
      if (!e.nome || IGNORAR.test(e.nome)) continue;
      const chave = chaveNome(e.nome);
      const ja = lista.find(j => j.id === e.id) || lista.find(j => j.loja === loja && chaveNome(j.nome) === chave);
      if (ja) {
        if (!ja.capa && !ja.capaPropria && e.capa) ja.capa = e.capa;
        if (!ja.hero && e.hero) ja.hero = e.hero;
        if (!ja.descricao && e.descricao) ja.descricao = e.descricao;
        continue;
      }
      const antigo = antigos.get(e.id) || {};
      lista.push({ ...antigo, id: e.id, nome: e.nome, loja, pasta: '', naoInstalado: true,
        capa: antigo.capaPropria ? antigo.capa : (antigo.capa || e.capa), hero: antigo.hero || e.hero,
        descricao: antigo.descricao || e.descricao || '', desenvolvedora: antigo.desenvolvedora || e.desenvolvedora || '',
        capaLarga: e.larga || '', lancar: { tipo: 'url', alvo: e.lancar || LOJAS[k].launcher } });
    }
  }
  const steam = tempoSteam();
  for (const j of lista) {
    const r = j.steamAppId && steam.get(j.steamAppId);
    if (r) { j.segundosSteam = Math.max(j.segundosSteam || 0, r.min * 60); j.ultimaSteam = Math.max(j.ultimaSteam || 0, r.ultima * 1000); }
  }
  dados.jogos = lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  salvar();
  return dados;
}

const achar = id => dados.jogos.find(j => j.id === id);

// ---- Tempo jogado: conta enquanto algum programa da pasta do jogo estiver aberto ----
const rastreando = new Set();
function pastaEmUso(pasta) {
  return new Promise(res => {
    const alvo = (pasta.endsWith('\\') ? pasta : pasta + '\\').replace(/'/g, "''");
    const cmd = `@(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith('${alvo}', [StringComparison]::OrdinalIgnoreCase) }).Count`;
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true }, (e, out) => res(!e && parseInt(out, 10) > 0));
  });
}
async function rastrear(jogo) {
  if (!jogo.pasta || rastreando.has(jogo.id)) return;
  rastreando.add(jogo.id);
  try {
    let espera = 0;
    while (espera < 240 && !(await pastaEmUso(jogo.pasta))) { await dormir(5000); espera += 5; }
    if (espera >= 240) return;
    let ultimo = Date.now();
    while (await pastaEmUso(jogo.pasta)) {
      await dormir(15000);
      const agora = Date.now();
      jogo.segundos = (jogo.segundos || 0) + Math.round((agora - ultimo) / 1000);
      ultimo = agora;
      salvar(); avisar();
    }
  } finally { rastreando.delete(jogo.id); }
}


// ---- Capas e informações da internet (ficam guardadas no PC) ----
const pastaCapas = () => path.join(app.getPath('userData'), 'capas');
const UA = { 'User-Agent': 'BibliotecaDeJogos/0.1' };

async function baixar(url, destino, headers = {}) {
  try {
    const r = await fetch(url, { headers: { ...UA, ...headers } });
    if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image')) return false;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 2000) return false;
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, b);
    return true;
  } catch { return false; }
}
async function json(url, headers = {}) {
  try { const r = await fetch(url, { headers: { ...UA, ...headers } }); return r.ok ? await r.json() : null; } catch { return null; }
}

// Jogos novos da Steam guardam a capa em pastas com código; esta consulta diz o endereço certo.
async function artesSteam(id) {
  const q = encodeURIComponent(JSON.stringify({ ids: [{ appid: Number(id) }], context: { language: 'brazilian', country_code: 'BR' }, data_request: { include_assets: true } }));
  const r = await json(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${q}`);
  const a = r && r.response && r.response.store_items && r.response.store_items[0] && r.response.store_items[0].assets;
  if (!a || !a.asset_url_format) return {};
  const u = n => n ? 'https://shared.akamai.steamstatic.com/store_item_assets/' + a.asset_url_format.replace('${FILENAME}', n) : null;
  return { capa: u(a.library_capsule_2x || a.library_capsule), hero: u(a.library_hero) };
}
const vertical = f => { try { const s = nativeImage.createFromPath(f).getSize(); return s.height > s.width; } catch { return false; } };
async function capaSteam(j, id = j.steamAppId) {
  const base = `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`;
  let artes = null;
  const novas = async () => artes || (artes = await artesSteam(id));
  if (!j.capa) {
    const f = path.join(pastaCapas(), `${j.id}.jpg`);
    if (await baixar(base + 'library_600x900.jpg', f)) j.capa = f;
    else { const a = await novas(); if (a.capa && await baixar(a.capa, f)) j.capa = f; else if (await baixar(base + 'header.jpg', f)) j.capa = f; }
  }
  if (!j.hero) {
    const f = path.join(pastaCapas(), `${j.id}-hero.jpg`);
    if (await baixar(base + 'library_hero.jpg', f)) j.hero = f;
    else { const a = await novas(); if (a.hero && await baixar(a.hero, f)) j.hero = f; }
  }
  if (!j.descricao || !j.capa) {
    const r = await json(`https://store.steampowered.com/api/appdetails?appids=${id}&l=brazilian`);
    const d = r && r[id] && r[id].success && r[id].data;
    if (d && !j.capa && d.header_image) {
      const f = path.join(pastaCapas(), `${j.id}.jpg`);
      if (await baixar(d.header_image, f)) j.capa = f;
    }
    if (d && !j.descricao) {
      j.descricao = (d.short_description || '').replace(/<[^>]+>/g, '');
      j.lancamento = d.release_date && d.release_date.date || '';
      j.generos = (d.genres || []).map(g => g.description);
      j.desenvolvedora = (d.developers || [])[0] || '';
    }
  }
}
async function capaGrid(j, chave) {
  const h = { Authorization: 'Bearer ' + chave };
  const busca = await json('https://www.steamgriddb.com/api/v2/search/autocomplete/' + encodeURIComponent(j.nome), h);
  const gid = busca && busca.data && busca.data[0] && busca.data[0].id;
  if (!gid) return;
  if (!j.capa) {
    const g = await json(`https://www.steamgriddb.com/api/v2/grids/game/${gid}?dimensions=600x900&types=static`, h);
    const u = g && g.data && g.data[0] && g.data[0].url;
    const f = path.join(pastaCapas(), `${j.id}.jpg`);
    if (u && await baixar(u, f)) j.capa = f;
  }
  if (!j.hero) {
    const g = await json(`https://www.steamgriddb.com/api/v2/heroes/game/${gid}?types=static`, h);
    const u = g && g.data && g.data[0] && g.data[0].url;
    const f = path.join(pastaCapas(), `${j.id}-hero.jpg`);
    if (u && await baixar(u, f)) j.hero = f;
  }
}
// Jogos adicionados na mão: ícone do programa e capa achada pelo nome na Steam.
const chaveNome = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[™®©]/g, '')
  .replace(/\b(launcher|the|edition|pc)\b/g, '').replace(/[^a-z0-9]/g, '');
async function steamPorNome(nome) {
  const r = await json(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(String(nome).slice(0, 80))}&cc=br&l=portuguese`);
  const alvo = chaveNome(nome);
  const it = ((r && r.items) || []).find(x => x.type === 'app' && alvo && chaveNome(x.name) === alvo);
  if (it) return it.id;
  // a busca da loja às vezes recusa pedidos; a da comunidade da Steam serve de reserva
  const c = await json(`https://steamcommunity.com/actions/SearchApps/${encodeURIComponent(String(nome).slice(0, 80))}`);
  const ic = (Array.isArray(c) ? c : []).find(x => alvo && chaveNome(x.name) === alvo);
  return ic ? Number(ic.appid) : null;
}
async function iconeDoPrograma(j) {
  try {
    const ic = await app.getFileIcon(j.lancar.alvo, { size: 'large' });
    if (ic.isEmpty()) return;
    fs.mkdirSync(pastaCapas(), { recursive: true });
    const f = path.join(pastaCapas(), `${j.id}-icone.png`);
    fs.writeFileSync(f, ic.toPNG());
    j.icone = f;
  } catch {}
}
let buscando = false;
async function buscarCapas() {
  if (buscando) return;
  buscando = true;
  try {
    // Capas que já estão no PC (de antes de sair e entrar na conta, por exemplo) voltam na hora, sem baixar de novo.
    let voltou = false;
    for (const j of dados.jogos) {
      if (j.capaPropria) continue;
      const fc = path.join(pastaCapas(), `${j.id}.jpg`), fh = path.join(pastaCapas(), `${j.id}-hero.jpg`);
      if (!j.capa && fs.existsSync(fc) && (!j.steamAppId || vertical(fc))) { j.capa = fc; voltou = true; }
      if (!j.hero && fs.existsSync(fh)) { j.hero = fh; voltou = true; }
    }
    if (voltou) { salvar(); avisar(); }
    // Busca o resto em 4 filas ao mesmo tempo (com muitos jogos novos, uma fila só demorava muito).
    const fila = [...dados.jogos];
    const uma = async () => { for (let j; (j = fila.shift());) await capaDe(j); };
    await Promise.all([uma(), uma(), uma(), uma()]);
  } finally { buscando = false; }
}
async function capaDe(j) {
  if (j.manual && !j.icone && j.lancar && j.lancar.alvo && fs.existsSync(j.lancar.alvo)) { await iconeDoPrograma(j); salvar(); avisar(); }
  if (j.capaPropria) return;
  const precisa = !j.capa || !j.hero || ((j.steamAppId || j.steamRef) && !j.descricao);
  if (!precisa) return;
  if (j.capaTentada && Date.now() - j.capaTentada < 7 * 86400000) return;
  const chave = dados.config.sgdbKey;
  if ((j.manual || (!j.capa && /^(Amazon|EA|Ubisoft)$/.test(j.loja))) && !j.steamAppId && !j.steamRef && !j.steamRefTentado) { j.steamRefTentado = true; const sid = await steamPorNome(j.nome); if (sid) j.steamRef = sid; }
  const ref = j.steamAppId || j.steamRef;
  if (!ref && !chave) {
    if (j.capaLarga && !j.capa) { j.capa = j.capaLarga; j.capaTentada = Date.now(); salvar(); avisar(); }
    else if (j.manual) { j.capaTentada = Date.now(); salvar(); }
    return; // sem chave, as outras lojas esperam
  }
  if (ref) await capaSteam(j, ref);
  if (chave && (!j.capa || !j.hero)) await capaGrid(j, chave);
  if (!j.capa && j.capaLarga) j.capa = j.capaLarga; // sem capa em pé, usa a imagem deitada da própria loja
  j.capaTentada = Date.now();
  salvar(); avisar();
}

ipcMain.handle('config:salvar', (_e, cfg) => {
  dados.config.sgdbKey = String(cfg.sgdbKey || '').trim();
  // uma chave nova libera nova tentativa para quem ficou sem capa
  for (const j of dados.jogos) if (!j.steamAppId && !j.capa) delete j.capaTentada;
  salvar();
  buscarCapas();
  return dados;
});
ipcMain.handle('capas:buscar', () => { for (const j of dados.jogos) delete j.capaTentada; salvar(); buscarCapas(); return dados; });
ipcMain.handle('jogo:capa-propria', async (_e, id) => {
  const j = achar(id);
  if (!j) return dados;
  const r = await dialog.showOpenDialog(win, { title: 'Escolha a imagem da capa', filters: [{ name: 'Imagem', extensions: ['jpg', 'jpeg', 'png', 'webp'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return dados;
  const f = path.join(pastaCapas(), `${j.id}-${Date.now()}${path.extname(r.filePaths[0]).toLowerCase()}`);
  fs.mkdirSync(pastaCapas(), { recursive: true });
  fs.copyFileSync(r.filePaths[0], f);
  j.capa = f; j.capaPropria = true;
  salvar();
  return dados;
});

// Buscar capa e fundo pelo nome (qualquer jogo da Steam) e escolher fundo do PC.
ipcMain.handle('capa:pesquisar', async (_e, termo) => {
  const q = String(termo || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const r = await json(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=br&l=portuguese`);
  return ((r && r.items) || []).filter(x => x.type === 'app' && !/(soundtrack|\bost\b|artbook|wallpaper)/i.test(x.name)).slice(0, 12).map(x => ({ id: x.id, nome: x.name, imagem: `https://cdn.cloudflare.steamstatic.com/steam/apps/${x.id}/header.jpg` }));
});
ipcMain.handle('capa:aplicar', async (_e, id, appid) => {
  const j = achar(id);
  if (!j || !/^\d+$/.test(String(appid))) return dados;
  j.steamRef = Number(appid);
  delete j.capa; delete j.hero; delete j.capaPropria; delete j.heroProprio; delete j.descricao;
  await capaSteam(j, j.steamRef);
  j.capaTentada = Date.now();
  salvar();
  return dados;
});
ipcMain.handle('jogo:fundo-proprio', async (_e, id) => {
  const j = achar(id);
  if (!j) return dados;
  const r = await dialog.showOpenDialog(win, { title: 'Escolha a imagem de fundo', filters: [{ name: 'Imagem', extensions: ['jpg', 'jpeg', 'png', 'webp'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return dados;
  const f = path.join(pastaCapas(), `${j.id}-fundo-${Date.now()}${path.extname(r.filePaths[0]).toLowerCase()}`);
  fs.mkdirSync(pastaCapas(), { recursive: true });
  fs.copyFileSync(r.filePaths[0], f);
  j.hero = f; j.heroProprio = true;
  salvar();
  return dados;
});
ipcMain.handle('abertura:ler', () => dados.config.semAbertura !== true);
ipcMain.handle('abertura:salvar', (_e, v) => { dados.config.semAbertura = !v; salvar(); return !!v; });

// ---- Aparência (visual personalizado, guardado no PC) ----
const VIS = ['tema', 'acento', 'fonte', 'cantos', 'tamanho', 'layout', 'faixa', 'fundoImagem'];
function limparVisual(v, semImagem) {
  const o = {};
  for (const k of VIS) {
    if (!v || !(k in v) || (semImagem && k === 'fundoImagem')) continue;
    if (k === 'tamanho') o[k] = Math.min(260, Math.max(130, Number(v[k]) || 170));
    else if (v[k] === null) o[k] = null;
    else o[k] = String(v[k]).slice(0, 300);
  }
  return o;
}
const juntarVisual = v => { dados.config.visual = { ...(dados.config.visual || {}), ...limparVisual(v) }; salvar(); return dados; };
ipcMain.handle('visual:salvar', (_e, v) => juntarVisual(v));
ipcMain.handle('visual:resetar', () => { dados.config.visual = {}; salvar(); return dados; });
ipcMain.handle('visual:imagem', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolha a imagem de fundo', filters: [{ name: 'Imagem', extensions: ['jpg', 'jpeg', 'png', 'webp'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return dados;
  const f = path.join(pastaCapas(), `fundo-${Date.now()}${path.extname(r.filePaths[0]).toLowerCase()}`);
  fs.mkdirSync(pastaCapas(), { recursive: true });
  fs.copyFileSync(r.filePaths[0], f);
  return juntarVisual({ fundoImagem: f });
});
ipcMain.handle('visual:exportar', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Salvar meu visual', defaultPath: 'meu-visual.json', filters: [{ name: 'Visual', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, JSON.stringify(limparVisual(dados.config.visual || {}, true), null, 2));
  return true;
});
ipcMain.handle('visual:importar', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolha um visual salvo', filters: [{ name: 'Visual', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return dados;
  try { return juntarVisual(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))); } catch { return dados; }
});

// ---- Backup ----
function backupDiario() {
  try {
    const pasta = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(pasta, { recursive: true });
    const hoje = path.join(pasta, `biblioteca-${new Date().toISOString().slice(0, 10)}.json`);
    if (fs.existsSync(arquivo()) && !fs.existsSync(hoje)) fs.copyFileSync(arquivo(), hoje);
    for (const f of fs.readdirSync(pasta).sort().reverse().slice(7)) fs.unlinkSync(path.join(pasta, f));
  } catch {}
}
ipcMain.handle('backup:exportar', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Salvar backup da biblioteca', defaultPath: `backup-biblioteca-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Backup', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  const copia = JSON.parse(JSON.stringify(dados));
  if (copia.config) { delete copia.config.sgdbKey; delete copia.config.contas; } // chaves e contas não vão para o arquivo de backup
  fs.writeFileSync(r.filePath, JSON.stringify(copia, null, 2));
  return true;
});
ipcMain.handle('backup:importar', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolha um backup', filters: [{ name: 'Backup', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { dados, ok: false };
  try {
    const b = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!Array.isArray(b.jogos)) return { dados, ok: false };
    const chave = dados.config.sgdbKey, contasLocais = dados.config.contas;
    const salvos = new Map(b.jogos.map(j => [j.id, j]));
    for (const j of dados.jogos) {
      const o = salvos.get(j.id);
      if (!o) continue;
      for (const k of [...CAMPOS, 'segundos', 'ultimaVez', 'capaPropria']) if (k in o) j[k] = o[k];
      if (o.capaPropria && o.capa && fs.existsSync(o.capa)) j.capa = o.capa;
    }
    for (const o of b.jogos) if (o.manual && !achar(o.id)) dados.jogos.push(o);
    dados.colecoes = Array.isArray(b.colecoes) ? b.colecoes : dados.colecoes;
    dados.config = { ...(b.config || {}), sgdbKey: chave, contas: contasLocais };
    salvar();
    return { dados: atualizar(), ok: true };
  } catch { return { dados, ok: false }; }
});

// ---- Atalho no controle (Xbox/XInput): lê o controle em segundo plano e abre a biblioteca ----
const COMBOS = { 'back-start': 0x0030, 'lb-rb-start': 0x0310, 'sticks': 0x00C0, 'guide': 0x0400 };
const mascaraDe = cfg => (cfg && cfg.combo === 'custom' && cfg.mascara) ? Number(cfg.mascara) : (COMBOS[cfg && cfg.combo] || COMBOS['back-start']);
const CLASSE_XI = `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class XI {
  [StructLayout(LayoutKind.Sequential)] public struct ST { public uint pk; public ushort b; public byte lt; public byte rt; public short lx, ly, rx, ry; }
  [DllImport("xinput1_4.dll", EntryPoint="#100")] static extern int GetEx(int i, out ST s);
  [DllImport("xinput1_4.dll", EntryPoint="XInputGetState")] static extern int Get(int i, out ST s);
  public static int Botoes() {
    int total = 0;
    for (int i = 0; i < 4; i++) {
      ST s; int r;
      try { r = GetEx(i, out s); } catch { r = Get(i, out s); }
      if (r == 0) total |= s.b;
    }
    return total;
  }
}
"@
`;
const SCRIPT_CONTROLE = `
param([int]$Mascara, [int]$Segura = 7)
${CLASSE_XI}
$ticks = 0; $disparado = $false
while ($true) {
  $b = [XI]::Botoes()
  if (($b -band $Mascara) -eq $Mascara) { $ticks++ } else { $ticks = 0; $disparado = $false }
  if ($ticks -ge $Segura -and -not $disparado) { $disparado = $true; [Console]::WriteLine('ABRIR'); [Console]::Out.Flush() }
  Start-Sleep -Milliseconds 100
}
`;
// Grava o atalho: espera o jogador segurar 2 ou mais botões por meio segundo e soltar.
const SCRIPT_GRAVAR = `
${CLASSE_XI}
$maior = 0; $estavel = 0; $anterior = 0; $limite = 150
while ($limite -gt 0) {
  $limite--
  $b = [XI]::Botoes()
  if ($b -ne 0) {
    if ($b -eq $anterior) { $estavel++ } else { $estavel = 0 }
    if ($estavel -ge 5) { $maior = $b }
  } else {
    if ($maior -ne 0) { break }
    $estavel = 0
  }
  $anterior = $b
  Start-Sleep -Milliseconds 100
}
[Console]::WriteLine('MASCARA ' + $maior)
`;
const NOMES_BOTOES = [[0x1000, 'A'], [0x2000, 'B'], [0x4000, 'X'], [0x8000, 'Y'], [0x100, 'LB'], [0x200, 'RB'], [0x40, 'clique do analógico esquerdo'], [0x80, 'clique do analógico direito'], [0x20, 'Voltar'], [0x10, 'Menu'], [0x400, 'Xbox'], [0x1, 'Cima'], [0x2, 'Baixo'], [0x4, 'Esquerda'], [0x8, 'Direita']];
const nomesDe = m => NOMES_BOTOES.filter(([bit]) => m & bit).map(([, n]) => n).join(' + ');
let leitorControle = null, bandeja = null, saindo = false, teclaRegistrada = null;
const segundoPlano = () => !!((dados.config.atalhoControle && dados.config.atalhoControle.ativo) || (dados.config.atalhoTeclado && dados.config.atalhoTeclado.ativo));

function mostrarJanela() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.jaMaximizada) { win.maximize(); win.jaMaximizada = true; }
  win.show();
  win.setAlwaysOnTop(true); win.focus(); win.setAlwaysOnTop(false); // garante ficar na frente de um jogo
}
function pararLeitor() { if (leitorControle) { leitorControle.kill(); leitorControle = null; } }
function iniciarLeitor() {
  pararLeitor();
  const cfg = dados.config.atalhoControle;
  if (!cfg || !cfg.ativo) return;
  const mascara = mascaraDe(cfg);
  const f = path.join(app.getPath('userData'), 'leitor-controle.ps1');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, SCRIPT_CONTROLE);
  leitorControle = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f, '-Mascara', String(mascara)], { windowsHide: true });
  leitorControle.stdout.on('data', d => { if (String(d).includes('ABRIR')) mostrarJanela(); });
  leitorControle.on('exit', () => { leitorControle = null; });
}
function ajustarBandeja() {
  const ativo = segundoPlano();
  if (ativo && !bandeja) {
    bandeja = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icone.png')).resize({ width: 16, height: 16 }));
    bandeja.setToolTip('Ludoteca');
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir a Ludoteca', click: mostrarJanela },
      { label: 'Sair de vez', click: () => { saindo = true; app.quit(); } },
    ]));
    bandeja.on('click', mostrarJanela);
  } else if (!ativo && bandeja) { bandeja.destroy(); bandeja = null; }
}
ipcMain.handle('controle:ler', () => {
  const c = dados.config.atalhoControle || { ativo: false, combo: 'back-start' };
  return { ...c, nomeCustom: c.mascara ? nomesDe(c.mascara) : '' };
});
ipcMain.handle('controle:gravar', () => new Promise(resolve => {
  pararLeitor(); // pausa o leitor para o atalho antigo não disparar durante a gravação
  const f = path.join(app.getPath('userData'), 'gravar-controle.ps1');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, SCRIPT_GRAVAR);
  let saida = '';
  const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true });
  p.stdout.on('data', d => { saida += d; });
  const fim = () => {
    iniciarLeitor();
    const m = /MASCARA (\d+)/.exec(saida);
    const mascara = m ? Number(m[1]) : 0;
    const botoes = NOMES_BOTOES.filter(([bit]) => mascara & bit).length;
    resolve(botoes >= 2 ? { ok: true, mascara, nomes: nomesDe(mascara) } : { ok: false, motivo: mascara ? 'um botão só' : 'nada' });
  };
  p.on('exit', fim);
  setTimeout(() => p.kill(), 20000);
}));
ipcMain.handle('controle:salvar', (_e, c) => {
  const antigo = dados.config.atalhoControle || {};
  const custom = c.combo === 'custom' && (c.mascara || antigo.mascara);
  dados.config.atalhoControle = custom
    ? { ativo: !!c.ativo, combo: 'custom', mascara: Number(c.mascara || antigo.mascara) }
    : { ativo: !!c.ativo, combo: COMBOS[c.combo] ? c.combo : 'back-start', mascara: antigo.mascara };
  salvar();
  ajustarBandeja(); iniciarLeitor();
  return dados.config.atalhoControle;
});
function alternarJanela() { if (win && win.isVisible() && win.isFocused()) win.hide(); else mostrarJanela(); }
function registrarTecla() {
  if (teclaRegistrada) { globalShortcut.unregister(teclaRegistrada); teclaRegistrada = null; }
  const c = dados.config.atalhoTeclado;
  if (!c || !c.ativo || !c.tecla) return true;
  try { if (globalShortcut.register(c.tecla, alternarJanela)) { teclaRegistrada = c.tecla; return true; } } catch {}
  return false; // outro programa já usa essa combinação, ou ela é inválida
}
ipcMain.handle('teclado:ler', () => dados.config.atalhoTeclado || { ativo: false, tecla: 'Control+Alt+J' });
ipcMain.handle('teclado:salvar', (_e, c) => {
  const tecla = String(c.tecla || 'Control+Alt+J').slice(0, 60);
  dados.config.atalhoTeclado = { ativo: !!c.ativo, tecla };
  const ok = registrarTecla();
  if (!ok) dados.config.atalhoTeclado.ativo = false;
  salvar(); ajustarBandeja();
  return { ...dados.config.atalhoTeclado, ok };
});
app.on('before-quit', () => { saindo = true; pararLeitor(); if (app.isReady()) globalShortcut.unregisterAll(); });

const CAMPOS = ['favorito', 'etiquetas', 'nota', 'colecoes', 'oculto', 'nome'];

ipcMain.handle('biblioteca:carregar', () => { const d = atualizar(); buscarCapas(); revisarContas(); return d; });

ipcMain.handle('jogo:salvar', (_e, id, patch) => {
  const j = achar(id);
  if (!j) return dados;
  for (const k of CAMPOS) if (k in patch) j[k] = patch[k];
  salvar();
  return dados;
});

function avisarUsuario(msg) { if (win && !win.isDestroyed()) win.webContents.send('aviso', msg); }

// Abre pelo Windows (Start-Process): pede permissão de administrador quando o programa exige e usa a pasta do programa como base.
function abrirPrograma(l) {
  return new Promise(resolve => {
    if (!l.alvo || !fs.existsSync(l.alvo)) { avisarUsuario(`Não achei o arquivo do jogo: ${l.alvo}. Ele foi movido ou apagado?`); return resolve(false); }
    const cmd = "try { $a = @{ FilePath = $env:BJ_EXE; WorkingDirectory = $env:BJ_DIR; ErrorAction = 'Stop' }; if ($env:BJ_ARGS) { $a.ArgumentList = $env:BJ_ARGS }; Start-Process @a } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
      windowsHide: true,
      env: { ...process.env, BJ_EXE: l.alvo, BJ_DIR: l.cwd || path.dirname(l.alvo), BJ_ARGS: l.args || '' },
    }, (e, _out, err) => {
      if (e) { avisarUsuario('Não consegui abrir: ' + (String(err || e.message).trim().split('\n')[0] || 'erro desconhecido')); resolve(false); }
      else resolve(true);
    });
  });
}

ipcMain.handle('jogo:jogar', async (_e, id) => {
  const j = achar(id);
  if (!j || !j.lancar) return dados;
  let ok = true;
  try {
    if (j.lancar.tipo === 'url') await shell.openExternal(j.lancar.alvo);
    else if (j.lancar.tipo === 'exe') ok = await abrirPrograma(j.lancar);
    else if (j.lancar.tipo === 'pasta') await shell.openPath(j.lancar.alvo);
  } catch (e) { avisarUsuario('Não consegui abrir: ' + e.message); ok = false; }
  if (!ok) return dados;
  j.ultimaVez = Date.now();
  salvar();
  if (j.lancar.tipo !== 'pasta') rastrear(j);
  avisar();
  return dados;
});

function urlLoja(j) {
  if (j.steamAppId && /^\d+$/.test(String(j.steamAppId))) return `https://store.steampowered.com/app/${j.steamAppId}`;
  if (j.loja === 'Epic') return `https://store.epicgames.com/pt-BR/browse?q=${encodeURIComponent(j.nome)}&sortBy=relevancy`;
  return null;
}
// ---- Desinstalar: quem apaga é sempre a loja ou o desinstalador do próprio jogo (com a confirmação dele) ----
const semBarra = p => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
// Procura o desinstalador que o jogo registrou no Windows (a mesma lista de "Aplicativos instalados").
function desinstaladorDoWindows(j) {
  return new Promise(res => {
    const cmd = "$k='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*';" +
      "@(Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.UninstallString } | ForEach-Object { [pscustomobject]@{ n = $_.DisplayName; p = $_.InstallLocation; u = $_.UninstallString } }) | ConvertTo-Json -Compress";
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, maxBuffer: 8 << 20 }, (e, out) => {
      let lista = [];
      try { lista = [].concat(JSON.parse(out || '[]') || []); } catch {}
      // nunca usar o desinstalador de outra loja (ex.: um mod manual dentro da pasta de um jogo da Steam apagaria o jogo todo)
      lista = lista.filter(x => !/steam:\/\/|steam\.exe|EpicGamesLauncher|uplay|EADesktop|GalaxyClient/i.test(x.u || ''));
      const pasta = semBarra(j.pasta), nome = chaveNome(j.nome);
      const achado = lista.find(x => pasta && x.p && semBarra(x.p) === pasta)
        || lista.find(x => pasta && x.p && semBarra(x.p).length > 3 && pasta.startsWith(semBarra(x.p) + '\\'))
        || lista.find(x => nome && x.n && chaveNome(x.n) === nome)
        || lista.find(x => pasta && /unins\d*\.exe/i.test(x.u || '') && String(x.u).toLowerCase().includes(pasta + '\\'));
      res(achado ? achado.u : null);
    });
  });
}
// Separa "C:\caminho\programa.exe" /args em programa e argumentos.
function partesComando(s) {
  s = String(s || '').trim();
  const m = s.match(/^"([^"]+)"\s*(.*)$/) || s.match(/^(.+?\.exe)\s*(.*)$/i);
  return m ? { alvo: m[1], args: m[2] } : { alvo: s, args: '' };
}
// Depois de abrir o desinstalador, confere de tempos em tempos; quando o jogo sai do PC, a lista se atualiza sozinha.
function vigiarDesinstalacao(j) {
  const ainda = () => (j.pasta && fs.existsSync(j.pasta)) && (j.loja === 'Xbox' || j.manual || escanearTudo().some(x => x.id === j.id));
  let vezes = 0;
  const t = setInterval(() => {
    if (++vezes > 120) return clearInterval(t); // desiste depois de 30 minutos
    if (ainda()) return;
    clearInterval(t); atualizar(); avisar();
  }, 15000);
}
ipcMain.handle('jogo:desinstalar', async (_e, id) => {
  const j = achar(id);
  if (!j || j.naoInstalado) return { ok: false };
  const app_ = 'ms-settings:appsfeatures';
  if (j.loja === 'Steam' && j.steamAppId) {
    await shell.openExternal('steam://uninstall/' + j.steamAppId).catch(() => {});
    vigiarDesinstalacao(j);
    return { ok: true, msg: 'A Steam vai pedir para confirmar a desinstalação.' };
  }
  if (j.loja === 'Xbox') {
    await shell.openExternal(app_).catch(() => {});
    return { ok: true, msg: `Abri "Aplicativos instalados" do Windows. Procure ${j.nome}, clique nos três pontinhos e em Desinstalar.` };
  }
  if (j.loja === 'Epic') {
    await shell.openExternal('com.epicgames.launcher://store/library').catch(() => {});
    vigiarDesinstalacao(j);
    return { ok: true, msg: `A Epic não deixa outro programa desinstalar. Abri a biblioteca da Epic: clique nos três pontinhos de ${j.nome} e em Desinstalar.` };
  }
  let u = await desinstaladorDoWindows(j);
  if (!u && j.pasta) { // jogos da GOG e outros instaladores comuns deixam o desinstalador na pasta
    const f = ['unins000.exe', 'uninstall.exe', 'Uninstall.exe'].map(n => path.join(j.pasta, n)).find(f => fs.existsSync(f));
    if (f) u = `"${f}"`;
  }
  if (!u) {
    await shell.openExternal(app_).catch(() => {});
    return { ok: true, msg: `Não achei o desinstalador de ${j.nome}. Abri "Aplicativos instalados" do Windows para você desinstalar por lá.` };
  }
  const p = partesComando(u);
  const ok = await abrirPrograma({ alvo: /^msiexec(\.exe)?$/i.test(p.alvo) ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'msiexec.exe') : p.alvo, args: p.args });
  if (!ok) return { ok: false };
  vigiarDesinstalacao(j);
  return { ok: true, msg: 'O desinstalador do jogo foi aberto. Confirme nele.' };
});
ipcMain.handle('jogo:loja', async (_e, id) => {
  const j = achar(id), u = j && urlLoja(j);
  if (u) await shell.openExternal(u); else avisarUsuario('Ainda não sei o endereço da loja deste jogo.');
});

// ---- Explorar: catálogo público da Steam + jogos grátis da Epic (sem chave, sem conta) ----
const arqExplorar = () => path.join(app.getPath('userData'), 'explorar.json');
const LISTAS = { top_sellers: 'Mais vendidos', new_releases: 'Novidades', specials: 'Promoções', coming_soon: 'Em breve', gog: 'Em alta na GOG' };
const reais = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const capaHeader = id => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
function itemGog(p, listas) {
  const pr = p.price || {};
  return {
    loja: 'GOG', id: 'gog-' + p.id, nome: p.title, url: p.storeLink || `https://www.gog.com/game/${p.slug}`,
    imagem: p.coverHorizontal || '', capaV: p.coverVertical || '', generos: (p.genres || []).map(g => g.name).slice(0, 3),
    preco: pr.final ? (pr.finalMoney && Number(pr.finalMoney.amount) === 0 ? 'Grátis' : pr.final) : '',
    original: pr.discount ? pr.base : '', desconto: pr.discount ? Math.abs(parseInt(pr.discount, 10)) || 0 : 0, listas
  };
}
async function montarExplorar() {
  const cat = await json('https://store.steampowered.com/api/featuredcategories?cc=br&l=portuguese');
  if (!cat) return null;
  const mapa = new Map();
  const juntar = (id, nome, chave) => {
    const c = mapa.get(id) || { loja: 'Steam', id, nome, listas: [] };
    if (!c.listas.includes(chave)) c.listas.push(chave);
    mapa.set(id, c);
  };
  for (const chave of ['top_sellers', 'new_releases', 'specials', 'coming_soon']) {
    for (const it of ((cat[chave] && cat[chave].items) || [])) if (it.id && it.type !== 1) juntar(it.id, it.name, chave);
  }
  // Mais vendidos de verdade (lista maior que a dos destaques).
  const top = await json('https://store.steampowered.com/search/results/?filter=topsellers&json=1&count=60&cc=br&l=portuguese');
  for (const it of ((top && top.items) || [])) {
    const m = String(it.logo || '').match(/\/apps\/(\d+)\//);
    if (m) juntar(Number(m[1]), it.name, 'top_sellers');
  }
  const itens = [...mapa.values()].slice(0, 110);
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < itens.length) {
      const c = itens[i++];
      const r = await json(`https://store.steampowered.com/api/appdetails?appids=${c.id}&cc=br&l=brazilian`);
      const d = r && r[c.id] && r[c.id].success && r[c.id].data;
      const cd = (d && d.content_descriptors && d.content_descriptors.ids) || [];
      if (!d || d.type !== 'game' || cd.includes(3) || cd.includes(4)) { c.ruim = true; continue; } // só jogos, sem conteúdo adulto explícito
      c.nome = d.name || c.nome;
      c.imagem = d.header_image || capaHeader(c.id);
      c.desc = (d.short_description || '').replace(/<[^>]+>/g, '');
      c.generos = (d.genres || []).map(g => g.description);
      c.lancamento = d.release_date && d.release_date.date || '';
      const p = d.price_overview;
      c.preco = d.is_free ? 'Grátis' : p ? p.final_formatted : '';
      c.desconto = p ? p.discount_percent : 0;
      c.original = p && p.discount_percent ? p.initial_formatted : '';
    }
  }));
  const gog = await json('https://catalog.gog.com/v1/catalog?limit=24&order=desc:trending&productType=in:game&countryCode=BR&currencyCode=BRL');
  const gogItens = ((gog && gog.products) || []).map(p => itemGog(p, ['gog']));
  const epic = [];
  const ep = await json('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR');
  for (const e of ((ep && ep.data && ep.data.Catalog && ep.data.Catalog.searchStore && ep.data.Catalog.searchStore.elements) || [])) {
    const agora = e.promotions && e.promotions.promotionalOffers && e.promotions.promotionalOffers.length;
    if (!agora || !e.price || e.price.totalPrice.discountPrice !== 0) continue;
    const slug = e.productSlug || (e.offerMappings && e.offerMappings[0] && e.offerMappings[0].pageSlug) || e.urlSlug;
    const img = (e.keyImages || []).find(k => k.type === 'OfferImageWide') || (e.keyImages || [])[0];
    if (!slug || !img) continue;
    const fim = e.promotions.promotionalOffers[0].promotionalOffers[0].endDate;
    epic.push({ nome: e.title, imagem: img.url, slug: String(slug).replace(/\/home$/, ''), ate: fim });
  }
  return { quando: Date.now(), itens: [...itens.filter(c => !c.ruim), ...gogItens], epic };
}
ipcMain.handle('explorar:carregar', async (_e, forcar) => {
  let c = null;
  try { c = JSON.parse(fs.readFileSync(arqExplorar(), 'utf8')); } catch {}
  if (!c || forcar || Date.now() - c.quando > 6 * 3600e3) {
    const novo = await montarExplorar();
    if (novo) { c = novo; try { fs.writeFileSync(arqExplorar(), JSON.stringify(c)); } catch {} }
  }
  return c ? { ...c, listas: LISTAS } : null;
});
ipcMain.handle('explorar:loja', async (_e, alvo) => {
  let u = null;
  // Abrir direto no aplicativo da loja (Steam/Epic); se não der, cai na página da web.
  const tentar = async x => { try { await shell.openExternal(x); return true; } catch { return false; } };
  const sid = /^\d+$/.test(String(alvo.steam || '')) ? alvo.steam : null;
  if (alvo.modo === 'instalar' && sid && await tentar(`steam://install/${sid}`)) return;
  if (alvo.modo === 'app' && sid && await tentar(`steam://store/${sid}`)) return;
  if (alvo.modo === 'app' && /^[a-z0-9-]+$/i.test(String(alvo.epic || '')) && await tentar(`com.epicgames.launcher://store/p/${alvo.epic}`)) return;
  if (sid) u = `https://store.steampowered.com/app/${sid}`;
  else if (/^[a-z0-9-]+$/i.test(String(alvo.epic || ''))) u = `https://store.epicgames.com/pt-BR/p/${alvo.epic}`;
  else if (/^https:\/\/www\.gog\.com\/[\w\/-]+$/.test(String(alvo.gog || ''))) u = alvo.gog;
  else if (typeof alvo.epicBusca === 'string') u = 'https://store.epicgames.com/pt-BR/browse?q=' + encodeURIComponent(alvo.epicBusca.slice(0, 80)) + '&sortBy=relevancy';
  if (u) await shell.openExternal(u);
});
// Tela de cada jogo do Explorar: detalhes, imagens, tamanho do download e requisitos.
const detalheLoja = new Map();
const semHtml = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d|div)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const gb = b => b >= 1e9 ? (b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
function requisitos(html) {
  const r = [];
  for (const li of String(html || '').split(/<li>/i).slice(1)) {
    const mm = li.match(/<strong>([^<]+?)<\/strong>([\s\S]*)/i);
    if (!mm) continue;
    const k = mm[1].replace(/:\s*$/, '').trim(), v = semHtml(mm[2]);
    if (k && v && !/outras|observa|som/i.test(k)) r.push([k, v.slice(0, 160)]);
  }
  return r;
}
async function detalheSteam(id) {
  const r = await json(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=br&l=brazilian`);
  const d = r && r[id] && r[id].success && r[id].data;
  if (!d) return null;
  const req = requisitos(d.pc_requirements && d.pc_requirements.minimum);
  const disco = req.find(([k]) => /armazen|disco|storage|espa/i.test(k));
  const p = d.price_overview, base = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/`;
  const shots = d.screenshots || [];
  return {
    nome: d.name, resumo: semHtml(d.short_description), texto: semHtml(d.about_the_game || d.detailed_description).slice(0, 5000),
    capa: base + 'library_600x900.jpg', capaReserva: d.header_image,
    arte: [base + 'library_hero.jpg', d.background_raw, shots[0] && shots[0].path_full].filter(Boolean),
    imagens: shots.slice(0, 9).map(s => ({ mini: s.path_thumbnail, grande: s.path_full })),
    dev: (d.developers || []).join(', '), editora: (d.publishers || []).join(', '),
    lancamento: (d.release_date && d.release_date.date) || '', emBreve: !!(d.release_date && d.release_date.coming_soon),
    generos: (d.genres || []).map(g => g.description), gratis: !!d.is_free,
    preco: d.is_free ? 'Grátis' : p ? p.final_formatted : '', original: p && p.discount_percent ? p.initial_formatted : '', desconto: p ? p.discount_percent : 0,
    tamanho: disco ? ((disco[1].match(/[\d.,]+\s*[GM]B/i) || [disco[1]])[0]) : '',
    ptbr: /portugu[eê]s[^,<]{0,6}brasil/i.test(d.supported_languages || ''),
    plataformas: Object.entries(d.platforms || {}).filter(([, v]) => v).map(([k]) => ({ windows: 'Windows', mac: 'Mac', linux: 'Linux' })[k] || k),
    req: req.filter(([k]) => !/armazen|disco|storage|espa/i.test(k)),
    nota: d.metacritic ? d.metacritic.score : null, avaliacoes: d.recommendations ? d.recommendations.total : 0,
    controle: d.controller_support === 'full', idade: Number(d.required_age) || 0
  };
}
async function detalheGog(gid) {
  const n = String(gid).replace(/^gog-/, '');
  if (!/^\d+$/.test(n)) return null;
  const d = await json(`https://api.gog.com/products/${n}?expand=description,screenshots,downloads&locale=pt-BR`);
  if (!d || !d.title) return null;
  const https = u => u ? (String(u).startsWith('//') ? 'https:' + u : String(u)) : '';
  const inst = ((d.downloads && d.downloads.installers) || []).filter(x => x.os === 'windows');
  const tam = inst.reduce((s, x) => Math.max(s, x.total_size || 0), 0);
  const ling = d.languages || {};
  const desc = d.description || {};
  return {
    nome: d.title, resumo: semHtml(desc.lead), texto: semHtml(desc.full).slice(0, 5000),
    arte: [https(d.images && d.images.background)].filter(Boolean),
    imagens: (d.screenshots || []).slice(0, 9).map(s => ({ mini: s.formatter_template_url.replace('{formatter}', 'product_card_v2_thumbnail_271').replace(/\.png$/, '.jpg'), grande: s.formatter_template_url.replace('{formatter}', 'ggvgl_2x').replace(/\.png$/, '.jpg') })),
    lancamento: d.release_date ? new Date(d.release_date).toLocaleDateString('pt-BR') : '',
    tamanho: tam ? gb(tam) : '', ptbr: Object.keys(ling).some(k => /^(br|pt-br)$/i.test(k)) || Object.values(ling).some(v => /brasil/i.test(v)),
    plataformas: Object.entries(d.content_system_compatibility || {}).filter(([, v]) => v).map(([k]) => ({ windows: 'Windows', osx: 'Mac', linux: 'Linux' })[k] || k)
  };
}
ipcMain.handle('explorar:detalhe', async (_e, alvo) => {
  if (!alvo) return null;
  const k = alvo.loja + ':' + alvo.id;
  if (detalheLoja.has(k)) return detalheLoja.get(k);
  let d = null;
  try {
    if (alvo.loja === 'Steam' && /^\d+$/.test(String(alvo.id))) d = await detalheSteam(Number(alvo.id));
    else if (alvo.loja === 'GOG') d = await detalheGog(alvo.id);
  } catch {}
  if (d) detalheLoja.set(k, d);
  return d;
});
// Busca em toda a loja da Steam e da GOG (a Epic bloqueia programas; abre no navegador).
const detalheBusca = new Map();
ipcMain.handle('explorar:buscar', async (_e, termo) => {
  const q = String(termo || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const [st, gg] = await Promise.all([
    json(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=br&l=portuguese`),
    json(`https://catalog.gog.com/v1/catalog?limit=12&query=like:${encodeURIComponent(q)}&order=desc:score&productType=in:game&countryCode=BR&currencyCode=BRL`)
  ]);
  const brutos = ((st && st.items) || []).filter(it => it.type === 'app' && !/(soundtrack|\bost\b|artbook|wallpaper)/i.test(it.name));
  // Confere cada resultado na Steam: só jogos de verdade e sem conteúdo adulto explícito.
  const detalhes = await Promise.all(brutos.map(async it => {
    if (detalheBusca.has(it.id)) return detalheBusca.get(it.id);
    const r = await json(`https://store.steampowered.com/api/appdetails?appids=${it.id}&cc=br&l=brazilian`);
    const d = r && r[it.id] && r[it.id].success && r[it.id].data;
    const cd = (d && d.content_descriptors && d.content_descriptors.ids) || [];
    const info = d ? { ok: d.type === 'game' && !cd.includes(3) && !cd.includes(4), generos: (d.genres || []).map(g => g.description).slice(0, 3), imagem: d.header_image, gratis: !!d.is_free } : { ok: true, generos: [] };
    detalheBusca.set(it.id, info);
    return info;
  }));
  const steam = brutos.map((it, i) => {
    const p = it.price, d = detalhes[i];
    if (!d.ok) return null;
    const desc = p && p.initial > p.final ? Math.round((1 - p.final / p.initial) * 100) : 0;
    return { loja: 'Steam', id: it.id, nome: it.name, imagem: d.imagem || capaHeader(it.id), reserva: it.tiny_image || '', generos: d.generos,
      preco: p ? (p.final ? reais(p.final) : 'Grátis') : d.gratis ? 'Grátis' : '', original: desc ? reais(p.initial) : '', desconto: desc, listas: [] };
  }).filter(Boolean);
  const gog = ((gg && gg.products) || []).filter(p => !/\b(demo|soundtrack)\b/i.test(p.title || '')).map(p => itemGog(p, []));
  return [...steam, ...gog];
});

// ---- Atualizações pelo GitHub ----
const REPO = 'sfpedrin/indentermination';
function versaoNum(v) { return String(v).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0); }
function ehMaior(a, b) { const x = versaoNum(a), y = versaoNum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
let ultimaVersaoAchada = null;
ipcMain.handle('atualizacao:info', () => {
  let data = null;
  for (const f of [path.join(process.resourcesPath || '', 'app.asar'), __filename]) { try { data = fs.statSync(f).mtimeMs; break; } catch {} }
  return { versao: app.getVersion(), data, empacotado: app.isPackaged };
});
ipcMain.handle('atualizacao:verificar', async () => {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { ...UA, Accept: 'application/vnd.github+json' } });
    if (r.status === 404) return { estado: 'sem-versao' };
    if (r.status === 403 || r.status === 429) return { estado: 'limite' };
    if (!r.ok) return { estado: 'erro' };
    const rel = await r.json();
    const versao = String(rel.tag_name || '').replace(/^v/i, '');
    const asset = (rel.assets || []).find(a => /\.exe$/i.test(a.name) && /^https:\/\/github\.com\//.test(a.browser_download_url || ''));
    const base = { versao, data: rel.published_at ? Date.parse(rel.published_at) : null, notas: String(rel.body || '').slice(0, 2000), tamanho: asset ? asset.size : 0 };
    if (!ehMaior(versao, app.getVersion())) return { estado: 'atual', ...base };
    if (!asset) return { estado: 'sem-instalador', ...base };
    ultimaVersaoAchada = { url: asset.browser_download_url, nome: asset.name.replace(/[^\w.\- ]/g, '_'), digest: asset.digest || '', tamanho: asset.size };
    return { estado: 'nova', ...base };
  } catch { return { estado: 'erro' }; }
});
ipcMain.handle('atualizacao:instalar', async () => {
  const v = ultimaVersaoAchada;
  if (!v || !app.isPackaged) return { ok: false, motivo: app.isPackaged ? 'Verifique as atualizações primeiro.' : 'Só funciona no programa instalado.' };
  try {
    const r = await fetch(v.url, { headers: UA });
    if (!r.ok || !r.body) return { ok: false, motivo: 'Não consegui baixar o instalador.' };
    const destino = path.join(app.getPath('temp'), v.nome);
    const out = fs.createWriteStream(destino), hash = crypto.createHash('sha256');
    let lido = 0, ultimo = 0;
    for await (const parte of r.body) {
      hash.update(parte); out.write(parte); lido += parte.length;
      if (win && !win.isDestroyed() && Date.now() - ultimo > 150) { ultimo = Date.now(); win.webContents.send('atualizacao:progresso', v.tamanho ? lido / v.tamanho : 0); }
    }
    await new Promise(res => out.end(res));
    const soma = hash.digest('hex');
    if (v.digest && v.digest.startsWith('sha256:') && v.digest.slice(7).toLowerCase() !== soma) { fs.rmSync(destino, { force: true }); return { ok: false, motivo: 'O arquivo baixado não confere com o original. Nada foi instalado.' }; }
    // Um pequeno script (fora do programa) espera a Ludoteca fechar, instala em silêncio por cima e abre de novo.
    const roteiro = path.join(app.getPath('temp'), 'ludoteca-atualizar.ps1');
    fs.writeFileSync(roteiro, [
      `Wait-Process -Id ${process.pid} -Timeout 60 -ErrorAction SilentlyContinue`,
      'Start-Sleep -Seconds 1',
      `Start-Process -FilePath '${destino.replace(/'/g, "''")}' -ArgumentList '/S' -Wait`,
      `Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}'`
    ].join('\r\n'), 'utf8');
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${roteiro.replace(/'/g, "''")}'`], { windowsHide: true }, () => {});
    setTimeout(() => { saindo = true; app.quit(); }, 400);
    return { ok: true };
  } catch (e) { return { ok: false, motivo: 'Falhou: ' + e.message }; }
});

// ---- Contas conectadas ----
async function consultarSteam(chave, id) {
  try {
    const r = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(chave)}&steamid=${encodeURIComponent(id)}&include_appinfo=1&include_played_free_games=1&include_free_sub=1&format=json`, { headers: UA });
    if (r.status === 401 || r.status === 403) return { erro: 'chave' };
    if (!r.ok) return { erro: 'rede' };
    const resp = (await r.json()).response || {};
    if (!Array.isArray(resp.games)) return { erro: 'privado' };
    return { jogos: resp.games.map(g => ({ appid: g.appid, nome: g.name, min: g.playtime_forever || 0, ultima: g.rtime_last_played || 0 })) };
  } catch { return { erro: 'rede' }; }
}
// Cada loja tem uma "gaveta" de sessão só dela, guardada no PC. O login é feito na página oficial da loja;
// a Ludoteca nunca vê a senha, só usa a sessão para ler a lista de jogos.
// Epic: o login é o da própria Epic, o mesmo caminho que launchers livres (Legendary, Heroic) usam.
// Depois do login a Epic entrega um código; com ele a Ludoteca pega uma chave de acesso que fica
// guardada só neste PC, protegida pelo Windows, e serve para ler a lista de jogos da conta.
const EPIC_APP = '34a02cf8f4414e29b15921876da36f9a', EPIC_CHAVE = 'daafbccc737745039dffe53d94fc76cf';
const EPIC_CODIGO = `https://www.epicgames.com/id/api/redirect?clientId=${EPIC_APP}&responseType=code`;
let epicCodigoNovo = null;
const LOJAS = {
  steam: { nome: 'Steam', login: 'https://steamcommunity.com/login/home/?goto=', dominio: 'steamcommunity.com', cookie: 'steamLoginSecure', biblioteca: 'https://steamcommunity.com/my/games/?tab=all', launcher: 'steam://open/games', lista: true },
  gog: { nome: 'GOG', login: 'https://www.gog.com/en/account', dominio: 'gog.com', cookie: 'gog-al', biblioteca: 'https://www.gog.com/pt/account', launcher: 'goggalaxy://openGalaxyClient', lista: true },
  epic: { nome: 'Epic Games', login: 'https://www.epicgames.com/id/login?redirectUrl=' + encodeURIComponent(EPIC_CODIGO), dominio: 'epicgames.com', cookie: 'EPIC_SSO', biblioteca: 'https://www.epicgames.com/account/transactions', launcher: 'com.epicgames.launcher://store', lista: true },
  xbox: { nome: 'Xbox', login: 'https://www.xbox.com/pt-BR/auth/msa?action=logIn', dominio: 'live.com', cookie: ['MSPAuth', 'MSPProf'], biblioteca: 'https://www.xbox.com/pt-BR/play', launcher: 'xbox://', lista: true },
  amazon: { nome: 'Amazon Games', login: '', dominio: 'amazon.com', cookie: 'at-main', biblioteca: 'https://gaming.amazon.com/home', launcher: 'amazon-games://', lista: true },
  ea: { nome: 'EA App', login: 'https://www.ea.com/login', dominio: 'ea.com', biblioteca: 'https://myaccount.ea.com/', launcher: 'origin2://' },
  ubisoft: { nome: 'Ubisoft Connect', login: 'https://account.ubisoft.com/pt-BR/login', dominio: 'ubisoft.com', biblioteca: 'https://account.ubisoft.com/', launcher: 'uplay://' }
};
const sessoesProntas = new Set();
function sessaoDe(loja) {
  const s = session.fromPartition('persist:conta-' + loja);
  if (!sessoesProntas.has(loja)) {
    // Alguns sites recusam login em "navegador desconhecido"; usamos a identificação normal do Chrome.
    s.setUserAgent(s.getUserAgent().replace(/\s(Electron|ludoteca|biblioteca-de-jogos)\/\S+/gi, ''));
    sessoesProntas.add(loja);
    // A Steam marca o login como "só desta vez": some quando o PC ou o programa reinicia.
    // Aqui ele ganha validade de 6 meses, para a Ludoteca continuar entrando sozinha.
    if (loja === 'steam') s.cookies.on('changed', (_e, c, _causa, removido) => {
      if (removido || c.expirationDate || !/steam(community|powered)\.com$/.test(c.domain)) return;
      const host = c.domain.replace(/^\./, '');
      s.cookies.set({ url: `https://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
        sameSite: c.sameSite, ...(c.hostOnly ? {} : { domain: c.domain }), expirationDate: Math.floor(Date.now() / 1000) + 180 * 86400 })
        .then(() => s.cookies.flushStore()).catch(() => {});
    });
  }
  return s;
}
async function logado(loja, aoFechar) {
  const l = LOJAS[loja];
  const cks = await sessaoDe(loja).cookies.get({ domain: l.dominio }).catch(() => []);
  if (l.cookie) { const nomes = [].concat(l.cookie); return cks.some(c => nomes.includes(c.name) && c.value); }
  return aoFechar ? cks.length >= 3 : false;
}
function janelaLoja(loja, url, entrar) {
  return new Promise(res => {
    const op = { width: 560, height: 780, autoHideMenuBar: true, title: (entrar ? 'Entrar: ' : '') + LOJAS[loja].nome,
      webPreferences: { partition: 'persist:conta-' + loja, contextIsolation: true, nodeIntegration: false, sandbox: true } };
    sessaoDe(loja);
    const w = new BrowserWindow(entrar ? op : { ...op, width: 1200, height: 820 });
    w.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: op.webPreferences } }));
    let ok = false;
    const pronto = () => { ok = true; clearInterval(vigia); setTimeout(() => { if (!w.isDestroyed()) w.close(); }, 900); };
    const vigia = entrar ? setInterval(async () => {
      if (w.isDestroyed()) return;
      if (loja === 'epic') {
        if (!w.webContents.getURL().startsWith('https://www.epicgames.com/id/api/redirect')) return;
        const t = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""').catch(() => '');
        let cod = null; try { cod = JSON.parse(t).authorizationCode; } catch {}
        if (cod) { epicCodigoNovo = cod; pronto(); }
        return;
      }
      if (loja === 'amazon') { if (amazonCodigo) pronto(); return; }
      if (await logado(loja)) pronto();
    }, 1200) : null;
    // A Amazon devolve o código no endereço para onde manda a janela depois do login.
    if (entrar && loja === 'amazon') {
      const ver = (_e, u) => { const c = codigoNaUrl(u); if (c) { amazonCodigo = c; pronto(); } };
      w.webContents.on('will-redirect', ver); w.webContents.on('will-navigate', ver); w.webContents.on('did-navigate', ver);
    }
    w.on('closed', async () => { if (vigia) clearInterval(vigia); res(ok || (entrar && await logado(loja, true))); });
    w.loadURL(url).catch(() => {});
  });
}
// Abre uma página escondida com a sessão da loja e lê algo dela.
function lerPagina(loja, url, js, ms = 25000) {
  return new Promise(res => {
    const w = new BrowserWindow({ show: false, webPreferences: { partition: 'persist:conta-' + loja, contextIsolation: true, sandbox: true } });
    sessaoDe(loja);
    let feito = false;
    const fim = v => { if (feito) return; feito = true; clearTimeout(t); if (!w.isDestroyed()) w.destroy(); res(v); };
    const t = setTimeout(() => fim(null), ms);
    w.webContents.on('did-finish-load', async () => { try { fim(await w.webContents.executeJavaScript(js)); } catch { fim(null); } });
    w.webContents.on('did-fail-load', (_e, cod, _d, _u, principal) => { if (principal && cod !== -3) fim(null); });
    w.loadURL(url).catch(() => {});
  });
}
const lerJson = (loja, url) => lerPagina(loja, url, 'document.body ? document.body.innerText : ""').then(t => { try { return JSON.parse(t); } catch { return null; } });

async function steamPeloLogin() {
  const ck = (await sessaoDe('steam').cookies.get({ name: 'steamLoginSecure' }).catch(() => []))[0];
  const id = ck ? decodeURIComponent(ck.value).split('||')[0].split('|')[0] : '';
  if (!/^\d{17}$/.test(id)) return { erro: 'sair' };
  // Lista oficial da Steam, lida com o próprio login (não precisa de chave).
  const tok = await tokenSteam();
  if (tok) {
    const r = await json(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?access_token=${encodeURIComponent(tok)}&steamid=${id}&include_appinfo=1&include_played_free_games=1&include_free_sub=1&language=brazilian`);
    const g = r && r.response && r.response.games;
    if (Array.isArray(g)) {
      const p = await json(`https://api.steampowered.com/ISteamUserOAuth/GetUserSummaries/v1/?access_token=${encodeURIComponent(tok)}&steamids=${id}`).catch(() => null);
      const nome = p && p.players && p.players[0] && p.players[0].personaname || '';
      return { id, nome, jogos: g.map(x => ({ appid: x.appid, nome: x.name, min: x.playtime_forever || 0, ultima: x.rtime_last_played || 0 })) };
    }
  }
  // jeito antigo: a página de jogos do perfil
  const txt = await lerPagina('steam', `https://steamcommunity.com/profiles/${id}/games/?tab=all`,
    `(() => { const t = document.querySelector('[data-profile-gameslist]'); return t ? t.getAttribute('data-profile-gameslist') : null; })()`);
  let d = null; try { d = JSON.parse(txt); } catch {}
  if (!d || !Array.isArray(d.rgGames)) return { erro: 'ler', id };
  return { id, nome: d.strProfileName || '', jogos: d.rgGames.map(g => ({ appid: g.appid, nome: g.name, min: g.playtime_forever || 0, ultima: g.rtime_last_played || 0 })) };
}
// Família Steam: a loja da Steam dá uma chave curta da web para quem está logado; com ela dá para
// consultar a biblioteca compartilhada da família.
async function tokenSteam() {
  const t = await lerPagina('steam', 'https://store.steampowered.com/pointssummary/ajaxgetasyncconfig', 'document.body ? document.body.innerText : ""');
  try { const k = JSON.parse(t).data.webapi_token; if (k) return k; } catch {}
  const ck = (await sessaoDe('steam').cookies.get({ name: 'steamLoginSecure' }).catch(() => []))[0];
  const v = ck ? decodeURIComponent(ck.value) : '';
  return v.includes('||') ? v.split('||')[1] : null;
}
async function familiaSteam(id, chave) {
  const tok = await tokenSteam();
  if (!tok) return null;
  const api = 'https://api.steampowered.com/IFamilyGroupsService/';
  const g = await json(`${api}GetFamilyGroupForUser/v1/?access_token=${encodeURIComponent(tok)}&steamid=${id}`);
  const gid = g && g.response && g.response.family_groupid;
  if (!gid) return g && g.response ? [] : null; // sem família = lista vazia; erro = não mexe
  const a = await json(`${api}GetSharedLibraryApps/v1/?access_token=${encodeURIComponent(tok)}&family_groupid=${gid}&include_own=false&include_excluded=false&include_free=false&steamid=${id}&language=brazilian`);
  const apps = (a && a.response && a.response.apps) || null;
  if (!apps) return null;
  // apelido de quem compartilha (só o apelido público da Steam)
  const donos = [...new Set(apps.flatMap(x => x.owner_steamids || []).map(String))].filter(x => x !== String(id));
  const nomes = {};
  if (chave && donos.length) {
    const r = await json(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(chave)}&steamids=${donos.slice(0, 100).join(',')}`);
    for (const p of (r && r.response && r.response.players) || []) nomes[p.steamid] = p.personaname;
  }
  for (const d of donos.slice(0, 12)) if (!nomes[d]) {
    try {
      const t = await (await fetch(`https://steamcommunity.com/profiles/${d}/?xml=1`, { headers: UA })).text();
      const m = t.match(/<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/);
      if (m && m[1].trim()) nomes[d] = m[1].trim().slice(0, 40);
    } catch {}
  }
  return apps.filter(x => !(x.owner_steamids || []).map(String).includes(String(id)) && !x.exclude_reason && x.name)
    .map(x => ({ appid: x.appid, nome: String(x.name).replace(/[®™]/g, '').trim(), tipo: x.app_type, dono: (x.owner_steamids || []).map(o => nomes[o]).filter(Boolean).join(', ') }));
}
async function tokenXbox(renovar) {
  const ses = sessaoDe('xbox');
  const pegar = async () => {
    const c = (await ses.cookies.get({}).catch(() => [])).find(x => x.name === 'XBXXtkhttp%3A%2F%2Fxboxlive.com');
    if (!c) return null;
    try { const td = JSON.parse(decodeURIComponent(c.value)).tokenData; return td && td.token && Date.parse(td.expiration) > Date.now() + 60000 ? td : null; } catch { return null; }
  };
  let td = await pegar();
  if (!td || renovar) {
    // Abrir o Xbox na web (escondido) renova o acesso da conta.
    await lerPagina('xbox', 'https://www.xbox.com/pt-BR/play', 'new Promise(r => setTimeout(() => r(1), 9000))', 30000);
    td = await pegar();
  }
  return td;
}
function xboxInstalados(pfns) {
  return new Promise(res => {
    if (!pfns.length) return res({});
    const cmd = "$pf = $env:BJ_PFN -split ';'; Get-AppxPackage | Where-Object { $pf -contains $_.PackageFamilyName } | ForEach-Object { try { $a = @((Get-AppxPackageManifest $_).Package.Applications.Application)[0].Id; \"$($_.PackageFamilyName)|$a|$($_.InstallLocation)\" } catch {} }";
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, env: { ...process.env, BJ_PFN: pfns.join(';') }, maxBuffer: 4e6 }, (e, out) => {
      const r = {};
      for (const l of String(out || '').split(/\r?\n/)) { const [pfn, app, pasta] = l.split('|'); if (pfn && app) r[pfn] = { pfn, app, pasta: pasta || '' }; }
      res(r);
    });
  });
}
async function xboxPeloLogin() {
  const td = await tokenXbox(false);
  if (!td) return { erro: 'sair' };
  const r = await fetch(`https://titlehub.xboxlive.com/users/xuid(${td.userXuid})/titles/titlehistory/decoration/image,detail`, {
    headers: { Authorization: `XBL3.0 x=${td.userHash};${td.token}`, 'x-xbl-contract-version': '2', 'Accept-Language': 'pt-BR', Accept: 'application/json' }
  }).catch(() => null);
  if (!r || !r.ok) return { erro: r && r.status === 401 ? 'sair' : 'rede' };
  const titulos = ((await r.json().catch(() => ({}))).titles || []).filter(t => t.type === 'Game' && (t.devices || []).includes('PC') || t.type === 'Game');
  const inst = await xboxInstalados(titulos.map(t => t.pfn).filter(Boolean));
  const https = u => u ? String(u).replace(/^http:/, 'https:') : '';
  return { nome: td.userGamertag || '', jogos: titulos.map(t => ({
    titleId: String(t.titleId), nome: t.name, imagem: https(t.displayImage),
    desc: (t.detail && t.detail.shortDescription) || '', dev: (t.detail && t.detail.developerName) || '',
    ultima: t.titleHistory && t.titleHistory.lastTimePlayed ? Date.parse(t.titleHistory.lastTimePlayed) : 0,
    gamePass: !!(t.gamePass && t.gamePass.isGamePass), instalado: t.pfn ? inst[t.pfn] || null : null,
    loja: t.bingId ? `ms-windows-store://pdp/?productid=${t.bingId}` : ''
  })) };
}
async function gogPeloLogin() {
  const base = 'https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=';
  const p1 = await lerJson('gog', base + 1);
  if (!p1 || !Array.isArray(p1.products)) return { erro: 'sair' };
  const produtos = [...p1.products];
  for (let p = 2; p <= Math.min(p1.totalPages || 1, 40); p++) { const x = await lerJson('gog', base + p); if (x && Array.isArray(x.products)) produtos.push(...x.products); }
  const u = await lerJson('gog', 'https://embed.gog.com/userData.json');
  return { nome: (u && u.username) || '', jogos: produtos.map(p => ({ id: String(p.id), nome: p.title, imagem: p.image ? 'https:' + p.image + '_392.jpg' : '', url: p.url ? 'https://www.gog.com' + p.url : '' })) };
}
// ---- Epic: lista de jogos da conta ----
async function epicToken(corpo) {
  const r = await fetch('https://account-public-service-prod.ol.epicgames.com/account/api/oauth/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(EPIC_APP + ':' + EPIC_CHAVE).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...corpo, token_type: 'eg1' })
  }).catch(() => null);
  return r && r.ok ? r.json().catch(() => null) : null;
}
const trancar = t => { try { return safeStorage.isEncryptionAvailable() && t ? safeStorage.encryptString(t).toString('base64') : ''; } catch { return ''; } };
const destrancar = t => { try { return t ? safeStorage.decryptString(Buffer.from(t, 'base64')) : ''; } catch { return ''; } };
// Se o site da Epic ainda lembra do login, ele entrega um código novo sem pedir senha.
const codigoEpic = () => lerPagina('epic', EPIC_CODIGO, 'document.body ? document.body.innerText : ""')
  .then(t => { try { return JSON.parse(t).authorizationCode || null; } catch { return null; } });
async function epicPeloLogin() {
  const c = dados.config.contas && dados.config.contas.epic;
  let tk = null;
  if (epicCodigoNovo) { tk = await epicToken({ grant_type: 'authorization_code', code: epicCodigoNovo }); epicCodigoNovo = null; }
  if (!tk && c && c.cofre) { const rt = destrancar(c.cofre); if (rt) tk = await epicToken({ grant_type: 'refresh_token', refresh_token: rt }); }
  if (!tk) { const cod = await codigoEpic(); if (cod) tk = await epicToken({ grant_type: 'authorization_code', code: cod }); }
  if (!tk || !tk.access_token) return { erro: 'sair' };
  const h = { Authorization: 'Bearer ' + tk.access_token };
  // 1) tudo que a conta tem
  const recs = [];
  let cursor = '';
  for (let i = 0; i < 40; i++) {
    const r = await json('https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), h);
    if (!r || !Array.isArray(r.records)) { if (!i) return { erro: 'rede' }; break; }
    recs.push(...r.records);
    cursor = r.responseMetadata && r.responseMetadata.nextCursor;
    if (!cursor) break;
  }
  // 2) nome, capa e tipo de cada item (o catálogo responde por "namespace")
  const porNs = new Map();
  for (const x of recs) if (x.namespace && x.catalogItemId && x.namespace !== 'ue' && x.sandboxType !== 'PRIVATE') {
    if (!porNs.has(x.namespace)) porNs.set(x.namespace, []);
    porNs.get(x.namespace).push(x);
  }
  const catalogo = {};
  const filas = [...porNs.entries()];
  const trabalhar = async () => {
    for (let job; (job = filas.shift());) {
      const [ns, itens] = job;
      for (let i = 0; i < itens.length; i += 40) {
        const ids = itens.slice(i, i + 40).map(x => 'id=' + encodeURIComponent(x.catalogItemId)).join('&');
        const r = await json(`https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/${encodeURIComponent(ns)}/bulk/items?${ids}&includeDLCDetails=true&includeMainGameDetails=true&country=BR&locale=pt-BR`, h);
        if (r) Object.assign(catalogo, r);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, trabalhar));
  // 3) só jogos (sem DLC, extras, testes ou ferramentas)
  const jogos = [], vistos = new Set();
  for (const x of recs) {
    const it = catalogo[x.catalogItemId];
    if (!it || !it.title || vistos.has(x.catalogItemId)) continue;
    const cats = (it.categories || []).map(k => k.path);
    if (!cats.includes('games') || cats.includes('addons') || it.mainGameItem) continue;
    const nome = String(it.title).replace(/[®™]/g, '').trim();
    const chave = nome.toLowerCase();
    if (IGNORAR.test(nome) || /\b(tech beta|playtest|public test(ing)?|benchmark|demo)\b/i.test(nome) || vistos.has(chave)) continue;
    vistos.add(x.catalogItemId); vistos.add(chave);
    const img = t => ((it.keyImages || []).find(k => k.type === t) || {}).url || '';
    jogos.push({ id: 'epic-' + x.catalogItemId, nome, ns: x.namespace, app: x.appName || '',
      capa: img('DieselGameBoxTall') || img('Thumbnail'), hero: img('DieselGameBox') || img('DieselGameBoxWide'),
      desenvolvedora: it.developer || '', descricao: String(it.description || '').replace(/<[^>]+>/g, '').slice(0, 600) });
  }
  return { nome: tk.displayName || '', cofre: trancar(tk.refresh_token), jogos };
}

// ---- Amazon Games: mesmo login do app Amazon Games (é o caminho que o Nile/Heroic usa) ----
// O login acontece na página da Amazon; ela devolve um código que vira uma chave guardada só neste PC.
const AMZ_TIPO = 'A2UMVHOX7UP4V7';
let amazonPedido = null, amazonCodigo = null;
const b64url = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function loginAmazon() {
  const serie = crypto.randomUUID().replace(/-/g, '').toUpperCase();
  const verificador = b64url(crypto.randomBytes(32));
  const cliente = Buffer.from(serie + '#' + AMZ_TIPO).toString('hex');
  amazonPedido = { serie, verificador, cliente }; amazonCodigo = null;
  const oid = 'http://specs.openid.net/auth/2.0';
  return 'https://www.amazon.com/ap/signin?' + new URLSearchParams({
    'openid.ns': oid, 'openid.claimed_id': oid + '/identifier_select', 'openid.identity': oid + '/identifier_select',
    'openid.mode': 'checkid_setup', 'openid.oa2.scope': 'device_auth_access', 'openid.ns.oa2': 'http://www.amazon.com/ap/ext/oauth/2',
    'openid.oa2.response_type': 'code', 'openid.oa2.code_challenge_method': 'S256', 'openid.oa2.client_id': 'device:' + cliente,
    language: 'pt_BR', marketPlaceId: 'ATVPDKIKX0DER', 'openid.return_to': 'https://www.amazon.com', 'openid.pape.max_auth_age': '0',
    'openid.assoc_handle': 'amzn_sonic_games_launcher', pageId: 'amzn_sonic_games_launcher',
    'openid.oa2.code_challenge': b64url(crypto.createHash('sha256').update(verificador).digest())
  });
}
const codigoNaUrl = u => { try { return new URL(u).searchParams.get('openid.oa2.authorization_code'); } catch { return null; } };
async function postJson(url, corpo, headers = {}) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(corpo) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function amazonPeloLogin() {
  const c = dados.config.contas && dados.config.contas.amazon;
  const ua = { 'User-Agent': 'AGSLauncher/1.0.0' };
  let acesso = '', renova = '', serie = c && c.serie, nome = (c && c.nome) || '';
  if (amazonCodigo && amazonPedido) {
    const r = await postJson('https://api.amazon.com/auth/register', {
      auth_data: { authorization_code: amazonCodigo, client_domain: 'DeviceLegacy', client_id: amazonPedido.cliente, code_algorithm: 'SHA-256',
        code_verifier: amazonPedido.verificador, use_global_authentication: false },
      registration_data: { app_name: 'AGSLauncher for Windows', app_version: '1.0.0', device_model: 'Windows', device_name: null,
        device_serial: amazonPedido.serie, device_type: AMZ_TIPO, domain: 'Device', os_version: '10.0.19044.0' },
      requested_extensions: ['customer_info', 'device_info'], requested_token_type: ['bearer', 'mac_dms'], user_context_map: {}
    }, ua);
    const ok = r && r.response && r.response.success;
    if (ok && ok.tokens && ok.tokens.bearer) {
      acesso = ok.tokens.bearer.access_token; renova = ok.tokens.bearer.refresh_token; serie = amazonPedido.serie;
      const ci = ok.extensions && ok.extensions.customer_info;
      nome = (ci && (ci.given_name || ci.name)) || nome;
    }
    amazonCodigo = null; amazonPedido = null;
  }
  if (!acesso && c && c.cofre) {
    renova = destrancar(c.cofre);
    const r = renova && await postJson('https://api.amazon.com/auth/token', { source_token: renova, source_token_type: 'refresh_token',
      requested_token_type: 'access_token', app_name: 'AGSLauncher for Windows', app_version: '1.0.0' }, ua);
    acesso = (r && r.access_token) || '';
  }
  if (!acesso || !serie) return { erro: 'sair' };
  const itens = [];
  let prox = null;
  for (let i = 0; i < 40; i++) {
    const r = await postJson('https://gaming.amazon.com/api/distribution/entitlements', {
      Operation: 'GetEntitlements', clientId: 'Sonic', syncPoint: null, nextToken: prox, maxResults: 50, productIdFilter: null,
      keyId: 'd5dc8b8b-86c8-4fc4-ae93-18c0def5314d', hardwareHash: crypto.createHash('sha256').update(serie).digest('hex').toUpperCase()
    }, { 'X-Amz-Target': 'com.amazon.animusdistributionservice.entitlement.AnimusEntitlementsService.GetEntitlements',
      'x-amzn-token': acesso, 'User-Agent': 'com.amazon.agslauncher.win/3.0.9202.1', 'Content-Encoding': 'amz-1.0' });
    if (!r || !Array.isArray(r.entitlements)) { if (!i) return { erro: 'rede' }; break; }
    itens.push(...r.entitlements);
    prox = r.nextToken;
    if (!prox) break;
  }
  const jogos = [], vistos = new Set();
  for (const e of itens) {
    const p = e.product || {};
    const nome = String(p.title || '').replace(/[®™]/g, '').trim();
    if (!nome || !p.id || vistos.has(nome.toLowerCase()) || IGNORAR.test(nome) || /\b(demo|playtest|beta)\b/i.test(nome)) continue;
    if (p.productLine && !/(:Game|FuelGame)$/i.test(p.productLine)) continue; // só jogos, sem itens de jogo
    vistos.add(nome.toLowerCase());
    const d = (p.productDetail && p.productDetail.details) || {};
    jogos.push({ id: 'amazon-' + p.id, nome, lancar: 'amazon-games://play/' + p.id, capa: '', larga: d.pgCrownImageUrl || '', hero: d.backgroundUrl1 || d.backgroundUrl2 || '',
      desenvolvedora: d.developer || '', descricao: String(d.shortDescription || p.description || '').slice(0, 600) });
  }
  return { nome, cofre: trancar(renova), serie, jogos };
}

// Lojas cuja lista vem de uma função própria (cada uma devolve { nome, jogos, ... } ou { erro }).
const LER_CONTA = { amazon: () => amazonPeloLogin() };
const MOTIVOS = {
  sair: 'A sessão não está ativa. Toque em Entrar e faça o login de novo.',
  ler: 'Entrei na conta, mas não consegui ler a lista de jogos. No perfil da Steam, deixe "Detalhes do jogo" visível e tente de novo.',
  chave: 'A Steam não aceitou a chave.', rede: 'Não consegui falar com a loja. Veja sua internet.', privado: 'O perfil da Steam está com os jogos escondidos.'
};
async function sincronizarConta(loja) {
  const contas = dados.config.contas = dados.config.contas || {};
  if (loja === 'steam') {
    let r = await steamPeloLogin();
    const antiga = contas.steam;
    const chave = antiga && antiga.chave;
    if (r.erro && chave) { const k = await consultarSteam(chave, antiga.id); r = k.erro ? r : { id: antiga.id, nome: antiga.nome, jogos: k.jogos }; }
    else if (!r.erro && chave) {
      // a página do perfil esconde alguns gratuitos; a lista oficial pela chave completa o que faltar
      const k = await consultarSteam(chave, r.id);
      if (!k.erro) { const tem = new Set(r.jogos.map(g => g.appid)); r.jogos.push(...k.jogos.filter(g => !tem.has(g.appid))); }
    }
    if (r.erro) return { ok: false, motivo: MOTIVOS[r.erro] };
    const familia = await familiaSteam(r.id, chave).catch(() => null);
    contas.steam = { ...(antiga || {}), id: r.id, nome: r.nome || (antiga && antiga.nome) || '', jogos: r.jogos, quando: Date.now(), conectado: true };
    if (familia) contas.steam.familia = familia;
  } else if (loja === 'xbox') {
    const r = await xboxPeloLogin();
    if (r.erro) return { ok: false, motivo: MOTIVOS[r.erro] };
    contas.xbox = { nome: r.nome, jogos: r.jogos, quando: Date.now(), conectado: true };
  } else if (loja === 'epic') {
    const r = await epicPeloLogin();
    if (r.erro) return { ok: false, motivo: MOTIVOS[r.erro] };
    contas.epic = { nome: r.nome, cofre: r.cofre, jogos: r.jogos, quando: Date.now(), conectado: true };
  } else if (loja === 'gog') {
    const r = await gogPeloLogin();
    if (r.erro) return { ok: false, motivo: MOTIVOS[r.erro] };
    contas.gog = { nome: r.nome, jogos: r.jogos, quando: Date.now(), conectado: true };
  } else if (LER_CONTA[loja]) {
    const r = await LER_CONTA[loja]();
    if (r.erro) {
      // sem login válido a conta deixa de aparecer como conectada, para o Pedro saber que precisa entrar de novo
      if (r.erro === 'sair' && contas[loja] && !(contas[loja].jogos || []).length) { contas[loja].conectado = false; salvar(); }
      return { ok: false, motivo: MOTIVOS[r.erro] };
    }
    contas[loja] = { ...r, quando: Date.now(), conectado: true };
  } else {
    if (!(await logado(loja, true))) return { ok: false, motivo: MOTIVOS.sair };
    contas[loja] = { ...(contas[loja] || {}), conectado: true, quando: Date.now() };
  }
  salvar(); atualizar(); avisar(); buscarCapas();
  return { ok: true };
}
ipcMain.handle('contas:ler', () => {
  const contas = dados.config.contas || {};
  const r = {};
  for (const [k, l] of Object.entries(LOJAS)) {
    const c = contas[k];
    const nomeLoja = { steam: 'Steam', gog: 'GOG', epic: 'Epic', xbox: 'Xbox', amazon: 'Amazon', ea: 'EA', ubisoft: 'Ubisoft' }[k];
    const doPc = dados.jogos.filter(j => j.loja === nomeLoja);
    r[k] = { nome: l.nome, conectado: !!(c && (c.conectado || c.chave || (c.jogos && c.jogos.length))), conta: c && c.nome || '', quando: c && c.quando || 0,
      total: doPc.length, instalados: doPc.filter(j => !j.naoInstalado).length, lista: !!l.lista };
  }
  return r;
});
ipcMain.handle('contas:entrar', async (_e, loja) => {
  if (!LOJAS[loja]) return { ok: false };
  const ok = await janelaLoja(loja, loja === 'amazon' ? loginAmazon() : LOJAS[loja].login, true);
  if (!ok) return { ok: false, motivo: 'O login não foi concluído. Se você entrou e a janela não fechou sozinha, feche-a e toque em Atualizar.' };
  return sincronizarConta(loja);
});
ipcMain.handle('contas:sincronizar', (_e, loja) => LOJAS[loja] ? sincronizarConta(loja) : { ok: false });
ipcMain.handle('contas:sair', async (_e, loja) => {
  if (!LOJAS[loja]) return false;
  await sessaoDe(loja).clearStorageData().catch(() => {});
  if (dados.config.contas) delete dados.config.contas[loja];
  salvar(); atualizar(); avisar();
  return true;
});
ipcMain.handle('contas:biblioteca', (_e, loja) => { if (LOJAS[loja]) janelaLoja(loja, LOJAS[loja].biblioteca, false); });
ipcMain.handle('contas:launcher', async (_e, loja) => {
  if (!LOJAS[loja]) return;
  try { await shell.openExternal(LOJAS[loja].launcher); }
  catch { avisarUsuario(`Não achei o aplicativo da ${LOJAS[loja].nome} neste PC. Use "Minha conta" para abrir pelo site.`); }
});
// Ao abrir o programa, atualiza sozinho as contas com lista de jogos (no máximo a cada 12 horas).
let contasRevisadas = false;
function revisarContas() {
  if (contasRevisadas) return; contasRevisadas = true;
  setTimeout(async () => {
    for (const loja of ['steam', 'gog', 'xbox', 'epic', ...Object.keys(LER_CONTA)]) {
      const c = dados.config.contas && dados.config.contas[loja];
      if (c && Date.now() - (c.quando || 0) > 12 * 3600e3) await sincronizarConta(loja).catch(() => {});
    }
  }, 8000);
}

ipcMain.handle('jogo:pasta', async (_e, id) => {
  const j = achar(id);
  if (j && j.pasta && fs.existsSync(j.pasta)) await shell.openPath(j.pasta);
});

ipcMain.handle('jogo:adicionar', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Escolha os programas ou jogos',
    filters: [{ name: 'Programas e atalhos', extensions: ['exe', 'lnk', 'bat', 'cmd'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (r.canceled) return dados;
  const novos = [], repetidos = [], falhas = [];
  for (const arq of r.filePaths) {
    let alvo = arq, args = '', cwd = '';
    const nome = path.basename(arq, path.extname(arq));
    if (arq.toLowerCase().endsWith('.lnk')) {
      try { const l = shell.readShortcutLink(arq); alvo = l.target; args = l.args || ''; cwd = l.cwd || ''; } catch { alvo = ''; }
      if (!alvo || !fs.existsSync(alvo)) { falhas.push(nome); continue; }
    }
    const id = 'manual-' + crypto.createHash('sha1').update(alvo.toLowerCase() + '|' + args).digest('hex').slice(0, 16);
    if (achar(id)) { repetidos.push(nome); continue; }
    dados.jogos.push({ id, manual: true, nome, loja: 'Manual', pasta: cwd || path.dirname(alvo), lancar: { tipo: 'exe', alvo, args, cwd } });
    novos.push(nome);
  }
  dados.jogos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  salvar();
  const partes = [];
  if (novos.length) partes.push(`Adicionado: ${novos.join(', ')}.`);
  if (repetidos.length) partes.push(`Já estava na biblioteca: ${repetidos.join(', ')}.`);
  if (falhas.length) partes.push(`Atalho sem programa válido: ${falhas.join(', ')}.`);
  if (partes.length) avisarUsuario(partes.join(' '));
  if (novos.length) buscarCapas();
  return dados;
});

ipcMain.handle('jogo:remover', (_e, id) => {
  const j = achar(id);
  if (j && j.manual) { dados.jogos = dados.jogos.filter(x => x.id !== id); salvar(); }
  return dados;
});

ipcMain.handle('colecoes:salvar', (_e, colecoes) => {
  dados.colecoes = colecoes.map(c => ({ id: String(c.id), nome: String(c.nome).slice(0, 40) }));
  const validas = new Set(dados.colecoes.map(c => c.id));
  for (const j of dados.jogos) if (j.colecoes) j.colecoes = j.colecoes.filter(id => validas.has(id));
  salvar();
  return dados;
});

// Os dados continuam na pasta de sempre, mesmo com o nome novo do app.
app.setPath('userData', process.env.BJ_DADOS || path.join(app.getPath('appData'), 'biblioteca-de-jogos'));
// Só uma janela por vez (evita abrir duas quando o programa já iniciou com o Windows).
if (!app.requestSingleInstanceLock()) app.exit(0); // a segunda cópia fecha na hora, sem barulho
app.on('second-instance', () => mostrarJanela());

// ---- Iniciar com o Windows ----
const opcoesInicio = abrir => ({ openAtLogin: abrir, path: process.execPath, args: app.isPackaged ? ['--oculto'] : [app.getAppPath(), '--oculto'] });
ipcMain.handle('janela:cores', (_e, simbolo) => { try { win.setTitleBarOverlay({ color: 'rgba(0,0,0,0)', symbolColor: /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(simbolo) ? simbolo : '#e9e9f2', height: 38 }); } catch {} });
ipcMain.handle('app:versao', () => app.getVersion());
ipcMain.handle('inicio:ler', () => !!dados.config.iniciarComWindows);
ipcMain.handle('inicio:salvar', (_e, abrir) => {
  app.setLoginItemSettings(opcoesInicio(!!abrir));
  dados.config.iniciarComWindows = !!abrir;
  salvar();
  return !!abrir;
});

app.whenReady().then(() => {
  backupDiario();
  dados = carregarArquivo();
  if (!dados.config.migradoCapasLargas) { // capas deitadas (imagem de cabeçalho) ganham nova busca pela capa em pé
    for (const j of dados.jogos) if (j.capa && !j.capaPropria && (j.steamAppId || j.steamRef) && fs.existsSync(j.capa) && !vertical(j.capa)) { delete j.capa; delete j.capaTentada; }
    dados.config.migradoCapasLargas = true; salvar();
  }
  if (!dados.config.migradoAurora) { // visual novo: quem usava o tema padrão antigo passa para o Aurora
    const v = dados.config.visual = dados.config.visual || {};
    if (!v.tema || v.tema === 'meia-noite') { v.tema = 'aurora'; delete v.acento; }
    dados.config.migradoAurora = true; salvar();
  }
  if (!dados.config.migradoLudoteca) { // limpa o registro de início automático com o nome antigo do app
    app.setLoginItemSettings({ openAtLogin: false, name: 'electron.app.Biblioteca de Jogos' });
    dados.config.migradoLudoteca = true; salvar();
  }
  if (dados.config.iniciarComWindows) app.setLoginItemSettings(opcoesInicio(true)); // renova o registro com o modo escondido
  const escondido = process.argv.includes('--oculto') && segundoPlano();
  win = new BrowserWindow({
    show: false,
    icon: path.join(__dirname, 'icone.png'),
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    backgroundColor: '#06070c', title: 'Ludoteca', autoHideMenuBar: true,
    // Barra de título integrada: os botões do Windows ficam por cima do vidro.
    titleBarStyle: 'hidden', titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#e9e9f2', height: 38 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // Sempre abre maximizada (primeira vez e quando liga com o Windows).
  win.once('ready-to-show', () => { if (!escondido) { win.maximize(); win.jaMaximizada = true; win.show(); } });
  // Com o atalho do controle ligado, fechar a janela só esconde o programa (ele continua escutando).
  win.on('close', e => {
    if (!saindo && segundoPlano()) { e.preventDefault(); win.hide(); }
  });
  ajustarBandeja(); iniciarLeitor(); registrarTecla();
});
app.on('window-all-closed', () => app.quit());

// Uso interno de teste: BJ_FOTO=arquivo.png tira uma foto da janela e fecha.
if (process.env.BJ_FOTO) {
  app.whenReady().then(() => setTimeout(async () => {
    if (process.env.BJ_ABRIR) { const r = await win.webContents.executeJavaScript(process.env.BJ_ABRIR); if (r !== undefined) fs.writeFileSync(process.env.BJ_FOTO + '.txt', String(r)); }
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BJ_FOTO, img.toPNG());
      app.quit();
    }, 900);
  }, 2500));
}

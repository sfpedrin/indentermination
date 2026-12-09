const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage, globalShortcut } = require('electron');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { escanearTudo, tempoSteam } = require('./scanner');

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
  const lista = achados.map(j => ({ ...(antigos.get(j.id) || {}), ...j }));
  for (const j of dados.jogos) if (j.manual && !ids.has(j.id)) lista.push(j);
  const steam = tempoSteam();
  for (const j of lista) {
    const r = j.steamAppId && steam.get(j.steamAppId);
    if (r) { j.segundosSteam = r.min * 60; j.ultimaSteam = r.ultima * 1000; }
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

async function capaSteam(j) {
  const id = j.steamAppId, base = `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`;
  if (!j.capa) {
    const f = path.join(pastaCapas(), `${j.id}.jpg`);
    if (await baixar(base + 'library_600x900.jpg', f) || await baixar(base + 'header.jpg', f)) j.capa = f;
  }
  if (!j.hero) {
    const f = path.join(pastaCapas(), `${j.id}-hero.jpg`);
    if (await baixar(base + 'library_hero.jpg', f)) j.hero = f;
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
let buscando = false;
async function buscarCapas() {
  if (buscando) return;
  buscando = true;
  try {
    for (const j of [...dados.jogos]) {
      if (j.capaPropria) continue;
      const precisa = !j.capa || !j.hero || (j.steamAppId && !j.descricao);
      if (!precisa) continue;
      if (j.capaTentada && Date.now() - j.capaTentada < 7 * 86400000) continue;
      const chave = dados.config.sgdbKey;
      if (!j.steamAppId && !chave) continue; // sem chave, as outras lojas esperam
      if (j.steamAppId) await capaSteam(j);
      if (chave && (!j.capa || !j.hero)) await capaGrid(j, chave);
      j.capaTentada = Date.now();
      salvar(); avisar();
    }
  } finally { buscando = false; }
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
  if (copia.config) delete copia.config.sgdbKey; // a chave não vai para o arquivo de backup
  fs.writeFileSync(r.filePath, JSON.stringify(copia, null, 2));
  return true;
});
ipcMain.handle('backup:importar', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolha um backup', filters: [{ name: 'Backup', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { dados, ok: false };
  try {
    const b = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!Array.isArray(b.jogos)) return { dados, ok: false };
    const chave = dados.config.sgdbKey;
    const salvos = new Map(b.jogos.map(j => [j.id, j]));
    for (const j of dados.jogos) {
      const o = salvos.get(j.id);
      if (!o) continue;
      for (const k of [...CAMPOS, 'segundos', 'ultimaVez', 'capaPropria']) if (k in o) j[k] = o[k];
      if (o.capaPropria && o.capa && fs.existsSync(o.capa)) j.capa = o.capa;
    }
    for (const o of b.jogos) if (o.manual && !achar(o.id)) dados.jogos.push(o);
    dados.colecoes = Array.isArray(b.colecoes) ? b.colecoes : dados.colecoes;
    dados.config = { ...(b.config || {}), sgdbKey: chave };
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
app.on('before-quit', () => { saindo = true; pararLeitor(); globalShortcut.unregisterAll(); });

const CAMPOS = ['favorito', 'etiquetas', 'nota', 'colecoes', 'oculto', 'nome'];

ipcMain.handle('biblioteca:carregar', () => { const d = atualizar(); buscarCapas(); return d; });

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
ipcMain.handle('jogo:loja', async (_e, id) => {
  const j = achar(id), u = j && urlLoja(j);
  if (u) await shell.openExternal(u); else avisarUsuario('Ainda não sei o endereço da loja deste jogo.');
});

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
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => mostrarJanela());

// ---- Iniciar com o Windows ----
const opcoesInicio = abrir => ({ openAtLogin: abrir, path: process.execPath, args: app.isPackaged ? ['--oculto'] : [app.getAppPath(), '--oculto'] });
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
  if (!dados.config.migradoLudoteca) { // limpa o registro de início automático com o nome antigo do app
    app.setLoginItemSettings({ openAtLogin: false, name: 'electron.app.Biblioteca de Jogos' });
    dados.config.migradoLudoteca = true; salvar();
  }
  if (dados.config.iniciarComWindows) app.setLoginItemSettings(opcoesInicio(true)); // renova o registro com o modo escondido
  const escondido = process.argv.includes('--oculto') && segundoPlano();
  win = new BrowserWindow({
    show: !escondido,
    icon: path.join(__dirname, 'icone.png'),
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    backgroundColor: '#090b11', title: 'Ludoteca', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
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

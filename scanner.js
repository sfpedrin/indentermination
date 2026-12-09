// Procura jogos instalados nas lojas. Só lê arquivos, nunca altera nada.
const fs = require('fs');
const path = require('path');

const IGNORAR = /(redistributable|soundtrack|audiobook|proton|steam linux runtime|steamworks|dedicated server|\bsdk\b|\bbeta tool)/i;

function lerAcf(texto, chave) {
  const m = texto.match(new RegExp('"' + chave + '"\\s+"([^"]*)"', 'i'));
  return m ? m[1] : '';
}

function bibliotecasSteam() {
  const bases = ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'];
  const achadas = new Set();
  for (const base of bases) {
    if (!fs.existsSync(base)) continue;
    achadas.add(base);
    try {
      const vdf = fs.readFileSync(path.join(base, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) achadas.add(m[1].replace(/\\\\/g, '\\'));
    } catch {}
  }
  return [...achadas];
}

function escanearSteam() {
  const jogos = [];
  for (const lib of bibliotecasSteam()) {
    const pasta = path.join(lib, 'steamapps');
    let arquivos = [];
    try { arquivos = fs.readdirSync(pasta).filter(f => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of arquivos) {
      try {
        const t = fs.readFileSync(path.join(pasta, f), 'utf8');
        const appid = lerAcf(t, 'appid');
        const nome = lerAcf(t, 'name');
        const dir = lerAcf(t, 'installdir');
        if (!appid || !nome || IGNORAR.test(nome)) continue;
        jogos.push({
          id: 'steam-' + appid, nome, loja: 'Steam',
          pasta: path.join(pasta, 'common', dir),
          lancar: { tipo: 'url', alvo: 'steam://rungameid/' + appid },
          steamAppId: appid,
        });
      } catch {}
    }
  }
  return jogos;
}

function escanearEpic() {
  const jogos = [];
  const dir = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
  let arquivos = [];
  try { arquivos = fs.readdirSync(dir).filter(f => f.endsWith('.item')); } catch { return jogos; }
  for (const f of arquivos) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (!j.DisplayName || IGNORAR.test(j.DisplayName)) continue;
      const nome = j.DisplayName.replace(/[®™]/g, '').trim();
      jogos.push({
        id: 'epic-' + (j.CatalogItemId || j.AppName), nome, loja: 'Epic',
        pasta: j.InstallLocation,
        lancar: { tipo: 'url', alvo: `com.epicgames.launcher://apps/${j.CatalogNamespace}%3A${j.CatalogItemId}%3A${j.AppName}?action=launch&silent=true` },
      });
    } catch {}
  }
  return jogos;
}

function escanearPastas(raizes, loja) {
  const jogos = [];
  for (const raiz of raizes) {
    let itens = [];
    try { itens = fs.readdirSync(raiz, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { continue; }
    for (const d of itens) {
      if (/launcher|cache|^ea (app|desktop)|^ubisoft game launcher/i.test(d.name)) continue;
      const pasta = path.join(raiz, d.name);
      jogos.push({ id: loja.toLowerCase() + '-' + d.name.toLowerCase().replace(/\W+/g, '-'), nome: d.name, loja, pasta, lancar: { tipo: 'pasta', alvo: pasta } });
    }
  }
  return jogos;
}

// GOG: lê o registro do Windows (só os jogos instalados).
function escanearGog() {
  const jogos = [];
  let saida = '';
  try { saida = require('child_process').execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return jogos; }
  for (const bloco of saida.split(/\r?\n(?=HKEY_)/)) {
    const v = n => { const m = bloco.match(new RegExp('^\\s+' + n + '\\s+REG_\\w+\\s+(.*)$', 'mi')); return m ? m[1].trim() : ''; };
    const nome = v('gameName'), pasta = v('path'), exe = v('exe'), id = v('gameID');
    if (!nome || !id || IGNORAR.test(nome)) continue;
    const alvo = exe && fs.existsSync(exe) ? exe : '';
    jogos.push({ id: 'gog-' + id, nome, loja: 'GOG', pasta, lancar: alvo ? { tipo: 'exe', alvo, args: v('launchParam'), dir: v('workingDir') || pasta } : { tipo: 'pasta', alvo: pasta } });
  }
  return jogos;
}

// Biblioteca da Epic: o launcher guarda a lista de jogos da conta (instalados ou não) em catcache.bin.
function bibliotecaEpic() {
  const lista = [];
  let itens = [];
  try {
    const bruto = fs.readFileSync('C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Catalog\\catcache.bin', 'utf8');
    itens = JSON.parse(Buffer.from(bruto.trim(), 'base64').toString('utf8'));
  } catch { return lista; }
  const vistos = new Set();
  for (const x of itens) {
    const cats = (x.categories || []).map(c => c.path);
    if (!cats.includes('games') || !x.id || !x.title || vistos.has(x.id)) continue;
    // o arquivo da Epic troca ® e ™ por '?'; tira esses sinais soltos do nome
    const nome = x.title.replace(/[®™]/g, '').replace(/(?<=[\p{L}\p{N}])\?(?=$|[\s:,])/gu, '').replace(/\s+\?+$/, '').trim();
    const chave = nome.toLowerCase();
    if (IGNORAR.test(nome) || /\b(tech beta|playtest|benchmark)\b/i.test(nome) || vistos.has(chave)) continue;
    vistos.add(x.id); vistos.add(chave);
    const img = t => ((x.keyImages || []).find(k => k.type === t) || {}).url || '';
    const app = ((x.releaseInfo || [])[0] || {}).appId || '';
    lista.push({
      id: 'epic-' + x.id, nome, ns: x.namespace, app,
      capa: img('DieselGameBoxTall'), hero: img('DieselGameBox'),
      desenvolvedora: x.developer || '', descricao: String(x.description || '').replace(/<[^>]+>/g, '').slice(0, 600)
    });
  }
  return lista;
}

// Conta da Steam que está entrada neste PC (para o Pedro não precisar digitar o número).
function contaSteamLocal() {
  try {
    const t = fs.readFileSync('C:\\Program Files (x86)\\Steam\\config\\loginusers.vdf', 'utf8');
    const blocos = [...t.matchAll(/"(\d{17})"\s*\{([^}]*)\}/g)].map(m => ({ id: m[1], nome: lerAcf(m[2], 'PersonaName'), recente: parseInt(lerAcf(m[2], 'timestamp'), 10) || 0 }));
    blocos.sort((a, b) => b.recente - a.recente);
    return blocos[0] || null;
  } catch { return null; }
}

function escanearTudo() {
  return [
    ...escanearSteam(),
    ...escanearEpic(),
    ...escanearGog(),
    ...escanearPastas(['C:\\Program Files\\EA Games', 'C:\\Program Files (x86)\\EA Games', 'C:\\Program Files\\Electronic Arts'], 'EA'),
    ...escanearPastas(['C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games'], 'Ubisoft'),
  ];
}

// Lê o tempo jogado e a última vez que a própria Steam registrou (guarda o maior entre as contas do PC).
function tempoSteam() {
  const mapa = new Map();
  const base = 'C:\\Program Files (x86)\\Steam\\userdata';
  let contas = [];
  try { contas = fs.readdirSync(base); } catch { return mapa; }
  for (const conta of contas) {
    let linhas;
    try { linhas = fs.readFileSync(path.join(base, conta, 'config', 'localconfig.vdf'), 'utf8').split(/\r?\n/); } catch { continue; }
    let dentro = false, prof = 0, appAtual = null;
    for (const l of linhas) {
      const s = l.trim();
      if (!dentro) { if (s === '"apps"') dentro = true, prof = -1; continue; }
      if (s === '{') { prof++; continue; }
      if (s === '}') { prof--; if (prof === 1) appAtual = null; if (prof < 0) break; continue; }
      const m = s.match(/^"([^"]+)"(?:\s+"([^"]*)")?$/);
      if (!m) continue;
      if (prof === 0 && m[2] === undefined) { appAtual = m[1]; continue; }
      if (prof === 1 && appAtual && m[2] !== undefined) {
        const reg = mapa.get(appAtual) || { min: 0, ultima: 0 };
        if (m[1] === 'Playtime') reg.min = Math.max(reg.min, parseInt(m[2], 10) || 0);
        if (m[1] === 'LastPlayed') reg.ultima = Math.max(reg.ultima, parseInt(m[2], 10) || 0);
        mapa.set(appAtual, reg);
      }
    }
  }
  return mapa;
}

module.exports = { escanearTudo, tempoSteam, contaSteamLocal, bibliotecaEpic, IGNORAR };

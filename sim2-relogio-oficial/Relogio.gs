/**
 * SIM 2 · RELÓGIO (Garmin fenix 5X) — projeto Apps Script SEPARADO do app do SIM 2.
 * Não altera nenhum arquivo do SIM 2 (Codigo.gs, Index.html...). Na planilha oficial:
 *   LÊ: Config (limites do semáforo), Atletas (id, nome, apelido, ativo), Pre, CMJ, Modelos, Agenda.
 *   GRAVA: só Grupos_Sessao e Execucao (abas novas). Nenhuma aba existente é escrita.
 * A chave fica em Chave.gs (criado na instalação, fora do repositório e das mensagens).
 * Para trocar a chave: editar Chave.gs, clasp push e nova versão da mesma implantação.
 *
 * Tudo por GET (o Connect IQ tem problemas com POST + redirecionamento do /exec):
 *   ?api=ping&chave=...                         → {ok:true, versao, hora}
 *   ?api=ler&chave=...[&data=yyyy-MM-dd]        → treinos do dia por grupo (sem data = hoje;
 *                                                 se hoje não tiver nada, o próximo dia com agenda)
 *   ?api=sinal&chave=...                        → semáforo de todos os atletas ativos (nome curto + cor),
 *                                                 do dia/sessão da última coleta de pré-treino. Cache de 45 s.
 *   ?api=gravar&chave=...&envio=ID&data=...&sessao=Principal|Dobra&grupo=...&treino=...
 *       &ini=HH:mm&fim=HH:mm&min=106&mprev=4600&marcas=1F,2A,3P
 *                                               → grava 1 linha em Grupos_Sessao (+ Execucao);
 *                                                 o mesmo envio de novo responde {ok:true, repetido:true}
 * marcas: ordem + F (feita), A (alterei) ou P (pulei), separadas por vírgula.
 * A metragem feita é calculada aqui: F e A contam a planejada, P conta zero.
 */

var PLANILHA_ID = '1NHwBhMOKL_tPh369QN1dVJ5UEL3UtCG8z0WY9mMRBRI'; // SIM 2 · DANAT · 2027 (oficial)
var TZ = 'America/Porto_Velho';
var VERSAO = 'oficial-1';

var CAB = {
  Grupos_Sessao: ['envio_id', 'data', 'sessao', 'treino', 'grupo', 'inicio', 'fim', 'minutos', 'duracao_status',
                  'metragem_prevista', 'metragem_feita', 'alterei_pendentes', 'carimbo'],
  Execucao: ['envio_id', 'data', 'sessao', 'grupo', 'ordem', 'descricao', 'status', 'metragem_prevista', 'metragem_corrigida', 'obs']
};

function doGet(e) {
  var p = (e && e.parameter) || {};
  var r;
  try {
    var ss = SpreadsheetApp.openById(PLANILHA_ID);
    if (typeof CHAVE_RELOGIO_ === 'undefined' || String(CHAVE_RELOGIO_).length < 12 || String(p.chave || '') !== String(CHAVE_RELOGIO_)) throw new Error('chave');
    if (p.api === 'ping') r = { ok: true, versao: VERSAO, hora: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm') };
    else if (p.api === 'ler') r = ler_(ss, p.data);
    else if (p.api === 'gravar') r = gravar_(ss, p);
    else if (p.api === 'sinal') r = sinal_(ss);
    else throw new Error('api');
  } catch (err) {
    r = { ok: false, erro: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- leitura ---------- */

function linhas_(ss, aba) {
  var sh = ss.getSheetByName(aba);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues();
  var cab = v[0].map(function (c) { return String(c).trim(); });
  return v.slice(1).map(function (l) { var o = {}; cab.forEach(function (c, i) { o[c] = l[i]; }); return o; });
}

function dia_(x) {
  if (x instanceof Date) return Utilities.formatDate(x, TZ, 'yyyy-MM-dd');
  return String(x || '').trim().replace(/^'/, '');
}

function config_(ss) {
  var m = {};
  linhas_(ss, 'Config').forEach(function (l) { if (l.chave) m[String(l.chave).trim()] = l.valor; });
  return m;
}

function num_(x, padrao) { var n = Number(String(x).replace(',', '.')); return isFinite(n) && x !== '' ? n : padrao; }

function seriesDoModelo_(modelos, nome) {
  var porOrdem = {};
  modelos.filter(function (l) { return String(l.modelo).trim() === nome; }).forEach(function (l) {
    var o = num_(l.ordem, 0);
    if (!porOrdem[o]) porOrdem[o] = { o: o, b: String(l.bloco || ''), r: Math.max(num_(l.rodadas, 1), 1), p: [] };
    porOrdem[o].p.push({ n: num_(l.parte, 1), x: num_(l.repeticoes, 1), d: num_(l.distancia_m, 0),
                         t: String(l.descricao || ''), i: String(l.intervalo || '') });
  });
  return Object.keys(porOrdem).map(function (k) { return porOrdem[k]; }).sort(function (a, b) { return a.o - b.o; })
    .map(function (s) {
      s.p.sort(function (a, b) { return a.n - b.n; });
      s.m = s.r * s.p.reduce(function (t, q) { return t + q.x * q.d; }, 0); // metragem da série
      s.p.forEach(function (q) { delete q.n; });
      return s;
    });
}

function ler_(ss, data) {
  var agenda = linhas_(ss, 'Agenda').map(function (l) { l.data = dia_(l.data); return l; }).filter(function (l) { return l.modelo; });
  var hoje = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var dia = data ? dia_(data) : hoje;
  var doDia = agenda.filter(function (l) { return l.data === dia; });
  if (!doDia.length && !data) {
    var futuros = agenda.map(function (l) { return l.data; }).filter(function (d) { return d > hoje; }).sort();
    if (futuros.length) { dia = futuros[0]; doDia = agenda.filter(function (l) { return l.data === dia; }); }
  }
  var modelos = linhas_(ss, 'Modelos');
  return {
    ok: true, data: dia,
    sessoes: doDia.map(function (l) {
      var series = seriesDoModelo_(modelos, String(l.modelo).trim());
      return { s: String(l.sessao), g: String(l.grupo), t: String(l.nome_no_relogio || l.modelo),
               m: series.reduce(function (t, x) { return t + x.m; }, 0), series: series };
    })
  };
}

/* ---------- gravação ---------- */

function txt_(v) { v = String(v === undefined ? '' : v).slice(0, 200); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function garantirAba_(ss, nome) {
  var sh = ss.getSheetByName(nome);
  if (!sh) { sh = ss.insertSheet(nome); sh.getRange(1, 1, 1, CAB[nome].length).setValues([CAB[nome]]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}

function gravar_(ss, p) {
  var envio = String(p.envio || '').trim();
  if (!/^[A-Za-z0-9_-]{6,60}$/.test(envio)) throw new Error('envio');
  var data = dia_(p.data);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('data');
  if (p.sessao !== 'Principal' && p.sessao !== 'Dobra') throw new Error('sessao');
  var min = num_(p.min, NaN);
  if (!(min >= 0 && min <= 300)) throw new Error('min');

  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var gs = garantirAba_(ss, 'Grupos_Sessao');
    var ja = linhas_(ss, 'Grupos_Sessao').some(function (l) { return String(l.envio_id) === envio; });
    if (ja) return { ok: true, repetido: true, envio: envio };

    // metragem planejada de cada série, pela Agenda + Modelos
    var plano = ler_(ss, data).sessoes.filter(function (s) { return s.s === p.sessao && s.g === String(p.grupo); })[0];
    var porOrdem = {};
    if (plano) plano.series.forEach(function (s) { porOrdem[s.o] = s; });
    var marcas = String(p.marcas || '').split(',').map(function (x) { return x.trim(); }).filter(String).slice(0, 80);
    var feita = 0, pend = 0, exec = [];
    marcas.forEach(function (mk) {
      var m = /^(\d+)([FAP])$/.exec(mk);
      if (!m) return;
      var s = porOrdem[Number(m[1])] || { m: 0, p: [] };
      var st = { F: 'Feita', A: 'Alterei', P: 'Pulei' }[m[2]];
      if (st !== 'Pulei') feita += s.m;
      if (st === 'Alterei') pend++;
      var desc = (s.r > 1 ? s.r + 'x (' : '') + s.p.map(function (q) { return q.x + 'x' + q.d + ' ' + q.t; }).join(' + ') + (s.r > 1 ? ')' : '');
      exec.push([envio, "'" + data, p.sessao, txt_(p.grupo), Number(m[1]), txt_(desc), st, s.m, '', '']);
    });
    var mprev = plano ? plano.m : num_(p.mprev, 0);
    gs.appendRow([envio, "'" + data, p.sessao, txt_(p.treino), txt_(p.grupo), txt_(p.ini), txt_(p.fim), min, 'Aguardando',
                  mprev, feita, pend, new Date()]);
    if (exec.length) {
      var ex = garantirAba_(ss, 'Execucao');
      ex.getRange(ex.getLastRow() + 1, 1, exec.length, exec[0].length).setValues(exec);
    }
    return { ok: true, repetido: false, envio: envio, metragem_prevista: mprev, metragem_feita: feita, alterei: pend };
  } finally { lock.releaseLock(); }
}

/* ---------- semáforo (mesma função avaliarAtleta do SIM 2, em Logica.gs) ---------- */

function cfgSinal_(m) {
  var n = function (k, p) { var x = Number(m[k]); return isFinite(x) && m[k] !== '' && m[k] !== undefined ? x : p; };
  return { janela: n('JANELA_DIAS', 28), minRespostas: n('MIN_RESPOSTAS', 10), hooperAlerta: n('HOOPER_ITEM_ALERTA', 6),
           psrVermelho: n('PSR_VERMELHO', 3), psrAmarelo: n('PSR_AMARELO', 5), dorForte: n('DOR_FORTE', 4),
           cmjNoSemaforo: String(m.CMJ_NO_SEMAFORO || '').toUpperCase() === 'SIM', cmjQuedaPct: n('CMJ_QUEDA_PCT', 7) };
}

function nomeCurto_(a) {
  var p = String(a.nome).trim().split(/\s+/);
  var base = String(a.apelido || '').trim() || p[0];
  return p.length > 1 ? base + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : base;
}

function ativo_(x) { var s = String(x).toUpperCase(); return s === 'SIM' || s === 'TRUE' || x === true; }

function sinal_(ss) {
  var cache = CacheService.getScriptCache();
  var guardado = cache.get('sinal');
  if (guardado) return JSON.parse(guardado);
  var cfg = cfgSinal_(config_(ss));
  var limite = Utilities.formatDate(new Date(Date.now() - 40 * 864e5), TZ, 'yyyy-MM-dd'); // janela do semáforo (28) com folga
  var ms = function (c) { return c instanceof Date ? c.getTime() : Number(new Date(c)) || 0; };
  var pre = linhas_(ss, 'Pre').map(function (l) { l.dia = dia_(l.dia); l.carimbo = ms(l.carimbo); l.atleta_id = String(l.atleta_id); return l; })
    .filter(function (l) { return /^\d{4}-\d{2}-\d{2}$/.test(l.dia) && l.dia >= limite; });
  var cmj = linhas_(ss, 'CMJ').map(function (l) { l.dia = dia_(l.dia); l.carimbo = ms(l.carimbo); l.atleta_id = String(l.atleta_id); return l; });
  var ult = pre.slice().sort(function (a, b) { return a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : a.carimbo - b.carimbo; }).pop();
  var dia = ult ? ult.dia : '';
  var atletas = linhas_(ss, 'Atletas').filter(function (a) { return a.id !== '' && ativo_(a.ativo); })
    .sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), 'pt'); });
  var lista = atletas.map(function (a) {
    var id = String(a.id), cor = '';
    if (dia) {
      var r = avaliarAtleta(pre.filter(function (l) { return l.atleta_id === id; }), cmj.filter(function (l) { return l.atleta_id === id; }), dia, cfg);
      cor = r.cor === 'cinza' ? '' : r.cor;
    }
    return [id, nomeCurto_(a), cor];
  });
  var out = { ok: true, dia: dia, sessao: ult ? String(ult.sessao) : '', total: lista.length, atletas: lista };
  cache.put('sinal', JSON.stringify(out), 45);
  return out;
}

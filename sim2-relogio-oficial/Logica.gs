/**
 * SIM 2 — Lógica (funções puras, sem APIs do Google; também roda no navegador da prévia).
 *
 * Escalas usadas no app (todas mostram as duas pontas escritas para o atleta):
 *  - Hooper Index original (Hooper & Mackinnon, 1995): sono, fadiga, estresse e dor muscular,
 *    cada um de 1 a 7, 1 = muito, muito bom/baixo e 7 = muito, muito ruim/alto. Soma 4–28: MAIOR = PIOR.
 *  - Humor (opcional, fora do índice): 1–7, maior = pior.
 *  - PSR, percepção subjetiva de recuperação (Laurent et al., 2011): 0–10, MAIOR = MELHOR.
 *  - PSE da sessão, CR-10 de Foster (2001): 0–10, maior = mais esforço. Carga = PSE × minutos (UA).
 *  - Dor por região: 1–10, maior = pior.
 *
 * Semáforo do dia (Pronto / Atenção / Conversar):
 *  - Modo PROVISÓRIO (menos de MIN_RESPOSTAS dias com resposta na janela): cortes fixos.
 *      Conversar: PSR ≤ PSR_VERMELHO (3), dor ≥ DOR_FORTE ou 2+ itens do Hooper ≥ HOOPER_ITEM_ALERTA.
 *      Atenção: PSR ≤ PSR_AMARELO (5), 1 item do Hooper ≥ HOOPER_ITEM_ALERTA ou qualquer dor.
 *      Pronto: o resto.
 *  - Modo INDIVIDUAL: uma bandeira por indicador fora do normal do próprio atleta
 *      (PSR com Z ≤ −1 ou no corte vermelho; Hooper com Z ≥ +1; item ≥ alerta; dor nova ou forte;
 *      queda do CMJ, se ligada). 0 bandeiras = Pronto, 1 = Atenção, 2+ = Conversar.
 *  - Dor articular → alerta da Fisioterapia, à parte, nos dois modos.
 */

var DIA_MS_ = 864e5;

function media_(a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; }
function dp_(a) {
  if (a.length < 2) return 0;
  var m = media_(a);
  return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1));
}
function arred_(x, c) { var f = Math.pow(10, c || 0); return Math.round(x * f) / f; }
function numOuNulo_(x) { return x === '' || x === null || x === undefined || !isFinite(Number(x)) ? null : Number(x); }
function somaDias_(dia, n) {
  var d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Idade no ano da temporada = temporada − ano de nascimento (regra CBDA). */
function categoriaPorNascimento(nascimento, temporada, cats) {
  var ano = Number(String(nascimento || '').slice(0, 4));
  if (!ano || ano < 1900) return { idade: '', categoria: '—', rotulo: 'Sem data de nascimento' };
  var idade = temporada - ano;
  for (var i = 0; i < cats.length; i++) {
    if (idade >= cats[i].min && idade <= cats[i].max) return { idade: idade, categoria: cats[i].categoria, rotulo: cats[i].rotulo };
  }
  return { idade: idade, categoria: '—', rotulo: 'Fora da tabela (' + idade + ' anos)' };
}

function doresDe_(l) {
  try { return JSON.parse(l.dor_json || '[]'); } catch (e) { return []; }
}

/**
 * pre: linhas da aba Pre de UM atleta (dia 'yyyy-MM-dd', carimbo ms, sessao, sono, fadiga, estresse,
 *      dor_muscular, hooper_total, psr, dor_max, dor_articular, dor_json)
 * cmj: linhas da aba CMJ de UM atleta (dia, media)
 * dia: dia avaliado. cfg: ver cfg_() em Codigo.gs.
 */
function avaliarAtleta(pre, cmj, dia, cfg) {
  var out = { status: 'Sem resposta', cor: 'cinza', modo: '', n: 0, respondeu: false, psr: null, hooper: null,
              itens: null, extremos: 0, dorMax: 0, dorResumo: '', fisio: false, bandeiras: [], zPsr: null, zHooper: null, cmjQueda: null };
  var ate = pre.filter(function (l) { return l.dia <= dia; }).sort(function (a, b) { return a.carimbo - b.carimbo; });
  var doDia = ate.filter(function (l) { return l.dia === dia; });
  if (!doDia.length) return out;
  out.respondeu = true;

  var ult = doDia[doDia.length - 1];
  var comHooper = doDia.filter(function (l) { return numOuNulo_(l.hooper_total) !== null; })[0];
  var inicio = somaDias_(dia, -cfg.janela);
  var base = ate.filter(function (l) { return l.dia < dia && l.dia >= inicio; });
  var diasBase = {}; base.forEach(function (l) { diasBase[l.dia] = 1; });
  out.n = Object.keys(diasBase).length;
  var individual = out.n >= cfg.minRespostas;
  out.modo = individual ? 'individual' : 'provisório';

  // PSR: a pior do dia (menor), comparada com sessões do mesmo tipo quando houver 5+.
  var psrs = doDia.map(function (l) { return numOuNulo_(l.psr); }).filter(function (x) { return x !== null; });
  var psr = psrs.length ? Math.min.apply(null, psrs) : null;
  out.psr = psr;
  if (psr !== null) {
    var daPior = doDia.filter(function (l) { return numOuNulo_(l.psr) === psr; })[0] || ult;
    var mesmo = base.filter(function (l) { return l.sessao === daPior.sessao && numOuNulo_(l.psr) !== null; });
    var usar = mesmo.length >= 5 ? mesmo : base.filter(function (l) { return numOuNulo_(l.psr) !== null; });
    if (usar.length >= 5) {
      var v = usar.map(function (l) { return Number(l.psr); });
      out.zPsr = arred_((psr - media_(v)) / Math.max(dp_(v), 1), 2);
      out.psrMedia = arred_(media_(v), 1);
    }
  }

  // Hooper (uma vez por dia)
  if (comHooper) {
    out.itens = { sono: Number(comHooper.sono), fadiga: Number(comHooper.fadiga), estresse: Number(comHooper.estresse), dor_muscular: Number(comHooper.dor_muscular) };
    out.hooper = Number(comHooper.hooper_total);
    out.extremos = ['sono', 'fadiga', 'estresse', 'dor_muscular'].filter(function (k) { return out.itens[k] >= cfg.hooperAlerta; }).length;
    var porDia = {};
    base.forEach(function (l) { if (numOuNulo_(l.hooper_total) !== null && porDia[l.dia] === undefined) porDia[l.dia] = Number(l.hooper_total); });
    var hv = Object.keys(porDia).map(function (k) { return porDia[k]; });
    if (hv.length >= 5) { out.zHooper = arred_((out.hooper - media_(hv)) / Math.max(dp_(hv), 1.5), 2); out.hooperMedia = arred_(media_(hv), 1); }
  }

  // Dor: o pior do dia e se é nova (região sem queixa nos 7 dias anteriores)
  var doresHoje = [];
  doDia.forEach(function (l) { doresHoje = doresHoje.concat(doresDe_(l)); });
  out.dorMax = doresHoje.reduce(function (m, d) { return Math.max(m, Number(d.nota) || 0); }, 0);
  out.fisio = doresHoje.some(function (d) { return d.tipo === 'Articular'; });
  var vistas = {};
  doresHoje.forEach(function (d) { if (!vistas[d.regiao] || vistas[d.regiao].nota < d.nota) vistas[d.regiao] = d; });
  out.dorResumo = Object.keys(vistas).map(function (k) { var d = vistas[k]; return k + ' (' + String(d.tipo).toLowerCase() + ', ' + d.nota + ')'; }).join('; ');
  var semana = {};
  base.filter(function (l) { return l.dia >= somaDias_(dia, -7); }).forEach(function (l) { doresDe_(l).forEach(function (d) { semana[d.regiao] = 1; }); });
  var dorNova = Object.keys(vistas).some(function (k) { return !semana[k]; });

  // CMJ: média do dia contra a média das 5 anteriores
  var cmjOk = cmj.filter(function (l) { return numOuNulo_(l.media) !== null && Number(l.media) > 0; })
    .sort(function (a, b) { return a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : (a.carimbo || 0) - (b.carimbo || 0); });
  var cmjDia = cmjOk.filter(function (l) { return l.dia === dia; }).map(function (l) { return Number(l.media); });
  var cmjAntes = cmjOk.filter(function (l) { return l.dia < dia; }).slice(-5).map(function (l) { return Number(l.media); });
  if (cmjDia.length && cmjAntes.length >= 3) out.cmjQueda = arred_((1 - media_(cmjDia) / media_(cmjAntes)) * 100, 1);

  if (!individual) {
    if ((psr !== null && psr <= cfg.psrVermelho) || out.dorMax >= cfg.dorForte || out.extremos >= 2) { out.status = 'Conversar'; out.cor = 'vermelho'; }
    else if ((psr !== null && psr <= cfg.psrAmarelo) || out.extremos === 1 || out.dorMax > 0) { out.status = 'Atenção'; out.cor = 'amarelo'; }
    else { out.status = 'Pronto'; out.cor = 'verde'; }
    if (psr !== null && psr <= cfg.psrAmarelo) out.bandeiras.push('Recuperação baixa (PSR ' + psr + ')');
    if (out.extremos) out.bandeiras.push(itensTxt_(out.extremos, cfg));
    if (out.dorMax) out.bandeiras.push('Dor ' + out.dorMax + '/10');
    return out;
  }

  // Diferença mínima em pontos, para não alarmar quem responde sempre igual.
  if (psr !== null && ((out.zPsr !== null && out.zPsr <= -1 && out.psrMedia - psr >= 2) || psr <= cfg.psrVermelho)) out.bandeiras.push('Recuperação abaixo do normal (PSR ' + psr + ')');
  var hooperAlto = out.zHooper !== null && out.zHooper >= 1 && out.hooper - out.hooperMedia >= 3;
  // Um único item ruim já sobe a soma: conta como uma bandeira só, a não ser com 2+ itens ruins.
  if (out.extremos >= 2) out.bandeiras.push(itensTxt_(out.extremos, cfg));
  else if (out.extremos === 1) out.bandeiras.push(itensTxt_(1, cfg) + (hooperAlto ? ' · soma ' + out.hooper : ''));
  else if (hooperAlto) out.bandeiras.push('Hooper acima do normal (' + out.hooper + ')');
  if (out.dorMax >= cfg.dorForte || (out.dorMax > 0 && dorNova)) out.bandeiras.push(dorNova ? 'Dor nova (' + out.dorMax + '/10)' : 'Dor forte (' + out.dorMax + '/10)');
  if (cfg.cmjNoSemaforo && out.cmjQueda !== null && out.cmjQueda >= cfg.cmjQuedaPct) out.bandeiras.push('Queda do CMJ (' + out.cmjQueda + '%)');
  var b = out.bandeiras.length;
  // Sinais graves são vermelhos mesmo sozinhos (igual ao modo provisório).
  if ((psr !== null && psr <= cfg.psrVermelho) || out.dorMax >= cfg.dorForte || out.extremos >= 2) b = Math.max(b, 2);
  out.status = b === 0 ? 'Pronto' : (b === 1 ? 'Atenção' : 'Conversar');
  out.cor = b === 0 ? 'verde' : (b === 1 ? 'amarelo' : 'vermelho');
  return out;
}

function itensTxt_(n, cfg) {
  return (n === 1 ? '1 item' : n + ' itens') + ' do Hooper em ' + cfg.hooperAlerta + ' ou mais';
}

/** Carga de Foster: soma dos últimos 7 dias, 7 anteriores, monotonia e strain (só com 3+ dias de treino). */
function resumoCarga(pos, dia) {
  var porDia = {};
  pos.forEach(function (l) { var c = numOuNulo_(l.carga_ua); if (c !== null) porDia[l.dia] = (porDia[l.dia] || 0) + c; });
  var semana = [], anterior = 0;
  for (var i = 6; i >= 0; i--) semana.push(porDia[somaDias_(dia, -i)] || 0);
  for (var j = 7; j <= 13; j++) anterior += porDia[somaDias_(dia, -j)] || 0;
  var total = semana.reduce(function (s, x) { return s + x; }, 0);
  var diasTreino = semana.filter(function (x) { return x > 0; }).length;
  var mono = null, strain = null;
  if (diasTreino >= 3) {
    var d = dp_(semana);
    mono = d > 0 ? arred_(media_(semana) / d, 2) : 9.99; // carga idêntica todos os dias = monotonia máxima
    strain = Math.round(total * mono);
  }
  return { semana: total, anterior: anterior, variacao: anterior ? arred_((total / anterior - 1) * 100, 0) : null,
           diasTreino: diasTreino, monotonia: mono, strain: strain, porDia: semana };
}

/**
 * SIM 2 · Sistema Integrado de Monitoramento — DANAT Assessoria
 * Serviço da DANAT para a equipe de rendimento da Miners Natação (temporada 2027).
 *
 * Arquivos do projeto Apps Script:
 *   Codigo.gs   → servidor (este arquivo): banco na planilha, login, regras de acesso
 *   Logica.gs   → semáforo, carga, categoria CBDA (funções puras)
 *   Index.html  → página única do app
 *   Estilo.html → visual (CSS)
 *   App.html    → telas (JavaScript do navegador)
 *
 * Regra de ouro de segurança: o navegador nunca diz "quem é". Toda função recebe o
 * token da sessão e o servidor descobre o usuário pelo token. O atleta só recebe os
 * dados dele, e nunca as anotações marcadas "só comissão".
 */

var TZ = 'America/Porto_Velho';
var VERSAO = '2.0.0';

var ABAS = {
  Config: ['chave', 'valor', 'explicacao'],
  Categorias: ['idade_min', 'idade_max', 'categoria', 'rotulo'],
  Atletas: ['id', 'nome', 'apelido', 'nascimento', 'sexo', 'grupo', 'seleto', 'ativo', 'pin_hash', 'pin_salt', 'foto_mini', 'foto_arquivo', 'criado_em'],
  Comissao: ['id', 'nome', 'funcao', 'papel', 'ativo', 'pin_hash', 'pin_salt'],
  Pre: ['carimbo', 'dia', 'atleta_id', 'nome', 'sessao', 'sono', 'fadiga', 'estresse', 'dor_muscular', 'hooper_total', 'humor', 'psr', 'tem_dor', 'dor_max', 'dor_articular', 'dor_resumo', 'dor_json', 'obs'],
  // pse/duracao_min/carga_agua = água; *_pf = preparação física; carga_ua = total da sessão
  Pos: ['carimbo', 'dia', 'atleta_id', 'nome', 'sessao', 'pse', 'duracao_min', 'carga_agua', 'fez_pf', 'pse_pf', 'duracao_pf', 'carga_pf', 'carga_ua', 'obs'],
  CMJ: ['carimbo', 'dia', 'atleta_id', 'nome', 'salto1', 'salto2', 'salto3', 'media', 'melhor', 'lancado_por'],
  Diario: ['id', 'carimbo', 'dia', 'atleta_id', 'nome', 'autor_id', 'autor', 'funcao', 'area', 'tema', 'texto', 'encaminhar', 'visivel_atleta'],
  Duracoes: ['dia', 'sessao', 'componente', 'minutos', 'alterado_por', 'carimbo'],
  Registro: ['carimbo', 'quem', 'acao', 'detalhe']
};

var CONFIG_PADRAO = [
  ['NOME_EQUIPE', 'Equipe de Rendimento · Miners Natação', 'Aparece no rodapé do app.'],
  ['TEMPORADA', 2027, 'Ano da temporada usado na categoria CBDA. AUTO = ano atual (vira em 1º/jan).'],
  ['GRUPOS', 'Velocidade,Meio fundo,Independente', 'Grupos de treino, separados por vírgula.'],
  ['NOME_GRUPO_SELETO', 'Bloco 4', 'Nome do grupo seleto da pré-temporada (só eles fazem o CMJ).'],
  ['DURACAO_PRINCIPAL_SEG', 90, 'Água no treino principal de segunda (min). Como no SIM 1. O Head Coach muda a de um dia no painel.'],
  ['DURACAO_PRINCIPAL_TER', 120, 'Água no treino principal de terça (min).'],
  ['DURACAO_PRINCIPAL_QUA', 90, 'Água no treino principal de quarta (min).'],
  ['DURACAO_PRINCIPAL_QUI', 120, 'Água no treino principal de quinta (min).'],
  ['DURACAO_PRINCIPAL_SEX', 90, 'Água no treino principal de sexta (min).'],
  ['DURACAO_PRINCIPAL_SAB', 120, 'Água no treino principal de sábado (min).'],
  ['DURACAO_PRINCIPAL_DOM', 0, 'Água no treino principal de domingo (min). 0 = não há treino.'],
  ['DURACAO_DOBRA', 60, 'Duração padrão (min) da água na dobra.'],
  ['DURACAO_PF_PRINCIPAL', 60, 'Duração padrão (min) da preparação física no treino principal. O Preparador Físico muda a de um dia no painel.'],
  ['DURACAO_PF_DOBRA', 60, 'Duração padrão (min) da preparação física na dobra.'],
  ['JANELA_DIAS', 28, 'Dias de histórico usados no semáforo individual.'],
  ['MIN_RESPOSTAS', 10, 'Respostas na janela para sair do modo provisório e usar o normal do próprio atleta.'],
  ['HOOPER_ITEM_ALERTA', 6, 'Item do Hooper (1–7) a partir do qual conta como extremo ruim.'],
  ['PSR_VERMELHO', 3, 'PSR igual ou abaixo disto = Conversar.'],
  ['PSR_AMARELO', 5, 'PSR igual ou abaixo disto (e acima do vermelho) = Atenção.'],
  ['DOR_FORTE', 4, 'Dor (1–10) a partir da qual conta como forte.'],
  ['CMJ_NO_SEMAFORO', 'NAO', 'SIM para a queda do CMJ virar bandeira no semáforo.'],
  ['CMJ_QUEDA_PCT', 7, 'Queda (%) do CMJ em relação à média recente que vira bandeira.'],
  ['PASTA_FOTOS_ID', '', 'Preenchido sozinho na instalação (pasta do Drive com as fotos).']
];

// Faixas CBDA pela idade no ano da temporada (ano da temporada − ano de nascimento).
var CATEGORIAS_PADRAO = [
  [0, 8, 'Pré-Mirim', 'Pré-Mirim'],
  [9, 9, 'Mirim 1', 'Mirim 1'],
  [10, 10, 'Mirim 2', 'Mirim 2'],
  [11, 11, 'Petiz 1', 'Petiz 1'],
  [12, 12, 'Petiz 2', 'Petiz 2'],
  [13, 13, 'Infantil 1', 'Infantil 1'],
  [14, 14, 'Infantil 2', 'Infantil 2'],
  [15, 15, 'Juvenil 1', 'Juvenil 1'],
  [16, 16, 'Juvenil 2', 'Juvenil 2'],
  [17, 17, 'Júnior 1', 'Júnior 1'],
  [18, 18, 'Júnior 2', 'Júnior 2 – 1º ano'],
  [19, 19, 'Júnior 2', 'Júnior 2 – 2º ano'],
  [20, 99, 'Sênior', 'Sênior']
];

var COMISSAO_PADRAO = [
  ['C1', 'Cadu', 'Head Coach', 'admin'],
  ['C2', 'Felipe', 'Preparador Físico', 'comissao'],
  ['C3', 'Yann', 'Fisioterapeuta', 'comissao']
];

/* ============================================================ página */

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('SIM 2 · DANAT')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // deixa abrir dentro do app instalável (cardososwim-oss.github.io/sim2)
}

function include(nome) {
  return HtmlService.createHtmlOutputFromFile(nome).getContent();
}

/* ============================================================ instalação e menu */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('SIM 2')
    .addItem('Instalar (primeira vez)', 'instalar')
    .addItem('Recalcular categorias', 'recalcularCategoriasMenu')
    .addItem('Gerar link do app', 'mostrarLink')
    .addItem('Ver código da comissão', 'mostrarCodigoComissao')
    .addToUi();
}

function instalar() {
  soDono_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ); // os dias são gravados no fuso de Porto Velho
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CODIGO_COMISSAO')) props.setProperty('CODIGO_COMISSAO', String(Math.floor(100000 + Math.random() * 900000)));
  props.setProperty('PLANILHA_ID', ss.getId());
  if (!props.getProperty('PIMENTA')) props.setProperty('PIMENTA', Utilities.getUuid() + Utilities.getUuid());

  Object.keys(ABAS).forEach(function (nome) { garantirAba_(ss, nome, ABAS[nome]); });

  var cfg = ss.getSheetByName('Config');
  var chaves = cfg.getRange(1, 1, Math.max(cfg.getLastRow(), 1), 1).getValues().map(function (l) { return String(l[0]); });
  CONFIG_PADRAO.forEach(function (l) { if (chaves.indexOf(l[0]) < 0) cfg.appendRow(l); });

  var cat = ss.getSheetByName('Categorias');
  if (cat.getLastRow() < 2) cat.getRange(2, 1, CATEGORIAS_PADRAO.length, 4).setValues(CATEGORIAS_PADRAO);

  var com = ss.getSheetByName('Comissao');
  if (com.getLastRow() < 2) {
    com.getRange(2, 1, COMISSAO_PADRAO.length, 5).setValues(COMISSAO_PADRAO.map(function (l) { return l.concat(['SIM']); }));
  }

  // Pasta das fotos no Drive (privada: só o dono da planilha vê; o app mostra as miniaturas).
  var mapa = lerConfigBruta_();
  if (!mapa.PASTA_FOTOS_ID) {
    var pasta = DriveApp.createFolder('SIM 2 · fotos dos atletas');
    gravarConfig_('PASTA_FOTOS_ID', pasta.getId());
  }

  // Colunas de texto puro (evita o Sheets transformar 2009-05-01 ou 007 em outra coisa).
  ['Atletas', 'Comissao'].forEach(function (n) { ss.getSheetByName(n).getRange('A:Z').setNumberFormat('@'); });
  [['Pre', 'B:B'], ['Pos', 'B:B'], ['CMJ', 'B:B'], ['Diario', 'A:C'], ['Duracoes', 'A:A']].forEach(function (x) { ss.getSheetByName(x[0]).getRange(x[1]).setNumberFormat('@'); });

  var padrao = ss.getSheetByName('Sheet1') || ss.getSheetByName('Página1') || ss.getSheetByName('Planilha1');
  if (padrao && ss.getSheets().length > 1 && padrao.getLastRow() === 0) ss.deleteSheet(padrao);

  var msg = 'SIM 2 instalado.\n\nCÓDIGO DA COMISSÃO (anote e passe só para Felipe e Yann): ' + props.getProperty('CODIGO_COMISSAO') +
    '\nEle é pedido quando alguém da comissão cria a senha pela primeira vez.\n\nPróximo passo: Implantar > Nova implantação > App da Web (veja o guia).';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); } // rodando pelo editor, a mensagem fica no Registro de execução
}

/** Funções de instalação só rodam pelo dono (no editor ou no menu da planilha), nunca pelo link do app. */
function soDono_() {
  var ativo = Session.getActiveUser().getEmail(), efetivo = Session.getEffectiveUser().getEmail();
  if (!ativo || ativo !== efetivo) throw new Error('Só o dono da planilha pode rodar isto.');
}

function mostrarCodigoComissao() {
  soDono_();
  SpreadsheetApp.getUi().alert('Código da comissão: ' + PropertiesService.getScriptProperties().getProperty('CODIGO_COMISSAO'));
}

function garantirAba_(ss, nome, cab) {
  var sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setBackground('#111111').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function mostrarLink() {
  soDono_();
  var url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert(url ? 'Link do app:\n' + url : 'Ainda não há implantação. Use Implantar > Nova implantação > App da Web.');
}

function recalcularCategoriasMenu() {
  SpreadsheetApp.getUi().alert('As categorias são calculadas na hora, pelo ano de nascimento e pela aba Categorias. Nada a recalcular.');
}

/* ============================================================ banco (planilha) */

function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('PLANILHA_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function aba_(nome) {
  var sh = ss_().getSheetByName(nome);
  if (!sh) throw new Error('A aba ' + nome + ' não existe. Rode a função instalar de novo (no Apps Script ou no menu SIM 2 > Instalar da planilha).');
  return sh;
}

var MEMO_ = {};
/** Lê uma aba como lista de objetos {coluna: valor, _linha: n} (guardada durante a execução). */
function ler_(nome) {
  if (!MEMO_[nome]) MEMO_[nome] = lerReal_(nome);
  return MEMO_[nome].map(function (o) { var c = {}; for (var k in o) c[k] = o[k]; return c; });
}

function lerReal_(nome) {
  var sh = aba_(nome);
  var v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  var cab = v[0].map(String);
  return v.slice(1).map(function (l, i) {
    var o = { _linha: i + 2 };
    cab.forEach(function (c, k) { o[c] = l[k]; });
    return o;
  });
}

/** Texto que começa com = + - @ viraria fórmula no Sheets: guarda como texto puro. */
function txt_(v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; }

function inserir_(nome, obj) {
  var cab = ABAS[nome];
  aba_(nome).appendRow(cab.map(function (c) { return obj[c] === undefined ? '' : txt_(obj[c]); }));
  delete MEMO_[nome];
}

function atualizar_(nome, linha, obj) {
  var sh = aba_(nome);
  var cab = ABAS[nome];
  Object.keys(obj).forEach(function (c) {
    var k = cab.indexOf(c);
    if (k >= 0) sh.getRange(linha, k + 1).setValue(txt_(obj[c]));
  });
  delete MEMO_[nome];
}

function registrar_(quem, acao, detalhe) {
  try { inserir_('Registro', { carimbo: new Date(), quem: quem, acao: acao, detalhe: detalhe || '' }); } catch (e) {}
}

function lerConfigBruta_() {
  var m = {};
  ler_('Config').forEach(function (l) { if (l.chave) m[String(l.chave).trim()] = l.valor; });
  return m;
}

function gravarConfig_(chave, valor) {
  var linhas = ler_('Config');
  for (var i = 0; i < linhas.length; i++) {
    if (String(linhas[i].chave).trim() === chave) { atualizar_('Config', linhas[i]._linha, { valor: valor }); return; }
  }
  inserir_('Config', { chave: chave, valor: valor, explicacao: '' });
}

var DIAS_SEMANA_ = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];

function cfg_() {
  var m = lerConfigBruta_();
  var n = function (k, p) { var x = Number(m[k]); return isFinite(x) && m[k] !== '' ? x : p; };
  var temporada = String(m.TEMPORADA || 'AUTO').toUpperCase() === 'AUTO'
    ? Number(Utilities.formatDate(new Date(), TZ, 'yyyy')) : n('TEMPORADA', Number(Utilities.formatDate(new Date(), TZ, 'yyyy')));
  return {
    equipe: m.NOME_EQUIPE || 'Equipe de Rendimento · Miners Natação',
    temporada: temporada,
    nomeSeleto: String(m.NOME_GRUPO_SELETO || 'Bloco 4'),
    grupos: String(m.GRUPOS || 'Velocidade,Meio fundo').split(',').map(function (s) { return s.trim(); }).filter(String),
    duracao: { Principal: n('DURACAO_PRINCIPAL', 120), Dobra: n('DURACAO_DOBRA', 60) },
    principalSemana: DIAS_SEMANA_.map(function (d) { return n('DURACAO_PRINCIPAL_' + d, n('DURACAO_PRINCIPAL', 120)); }), // índice 0 = domingo
    duracaoPf: { Principal: n('DURACAO_PF_PRINCIPAL', 60), Dobra: n('DURACAO_PF_DOBRA', 60) },
    janela: n('JANELA_DIAS', 28),
    minRespostas: n('MIN_RESPOSTAS', 10),
    hooperAlerta: n('HOOPER_ITEM_ALERTA', 6),
    psrVermelho: n('PSR_VERMELHO', 3),
    psrAmarelo: n('PSR_AMARELO', 5),
    dorForte: n('DOR_FORTE', 4),
    cmjNoSemaforo: String(m.CMJ_NO_SEMAFORO || '').toUpperCase() === 'SIM',
    cmjQuedaPct: n('CMJ_QUEDA_PCT', 7),
    pastaFotos: m.PASTA_FOTOS_ID || ''
  };
}

function categorias_() {
  return ler_('Categorias').filter(function (l) { return l.categoria !== ''; }).map(function (l) {
    return { min: Number(l.idade_min), max: Number(l.idade_max), categoria: String(l.categoria), rotulo: String(l.rotulo || l.categoria) };
  });
}

function hoje_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

function diaTexto_(x) {
  if (x instanceof Date) return Utilities.formatDate(x, ss_().getSpreadsheetTimeZone() || TZ, 'yyyy-MM-dd');
  return String(x || '').slice(0, 10);
}

function sim_(x) { var s = String(x).toUpperCase(); return s === 'SIM' || s === 'TRUE' || x === true; }

/* ============================================================ senha (PIN) */

function hashPin_(pin, salt) {
  var pimenta = PropertiesService.getScriptProperties().getProperty('PIMENTA') || '';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin + ':' + pimenta, Utilities.Charset.UTF_8);
  var sal = Utilities.newBlob(salt).getBytes();
  for (var i = 0; i < 500; i++) bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes.concat(sal));
  return Utilities.base64Encode(bytes);
}

function validarPinFormato_(pin) {
  if (!/^\d{4,6}$/.test(String(pin))) throw new Error('A senha precisa ter de 4 a 6 números.');
  if (/^(\d)\1+$/.test(pin) || '0123456789'.indexOf(pin) >= 0 || '9876543210'.indexOf(pin) >= 0) {
    throw new Error('Senha fácil demais (números repetidos ou em sequência). Escolha outra.');
  }
}

function pessoa_(tipo, id) {
  var lista = ler_(tipo === 'comissao' ? 'Comissao' : 'Atletas');
  for (var i = 0; i < lista.length; i++) if (String(lista[i].id) === String(id) && sim_(lista[i].ativo)) return lista[i];
  throw new Error('Pessoa não encontrada ou inativa.');
}

/** No login aparece só o primeiro nome (ou apelido) e a inicial do último sobrenome. */
function nomeCurto_(a) {
  var p = String(a.nome).trim().split(/\s+/);
  var base = String(a.apelido || '').trim() || p[0];
  return p.length > 1 ? base + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : base;
}

/** Lista para a tela de login: nome curto, função e se já tem senha (nunca o hash). */
function listarPessoas() {
  var cats = categorias_(), cfg = cfg_();
  return {
    atletas: ler_('Atletas').filter(function (a) { return sim_(a.ativo); }).map(function (a) {
      return { id: String(a.id), nome: nomeCurto_(a), temPin: !!a.pin_hash };
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt'); }),
    comissao: ler_('Comissao').filter(function (c) { return sim_(c.ativo); }).map(function (c) {
      return { id: String(c.id), nome: String(c.nome), funcao: String(c.funcao), temPin: !!c.pin_hash };
    }),
    equipe: cfg.equipe
  };
}

function tipo_(t) { return t === 'comissao' ? 'comissao' : 'atleta'; }

/**
 * Primeiro acesso. Para provar quem é: o atleta confirma a data de nascimento cadastrada;
 * a comissão digita o código da comissão (gerado na instalação).
 */
function criarPin(tipo, id, pin, prova) {
  tipo = tipo_(tipo);
  pin = String(pin);
  validarPinFormato_(pin);
  contarTentativa_(tipo, id);
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var p = pessoa_(tipo, id);
    if (p.pin_hash) throw new Error('Esta pessoa já tem senha. Se esqueceu, peça para a comissão resetar.');
    if (tipo === 'comissao') {
      if (String(prova || '').trim() !== PropertiesService.getScriptProperties().getProperty('CODIGO_COMISSAO')) throw new Error('Código da comissão incorreto.');
    } else if (!normalizaData_(prova) || normalizaData_(prova) !== normalizaData_(p.nascimento)) {
      throw new Error('A data de nascimento não confere com o cadastro. Fale com a comissão.');
    }
    var salt = Utilities.getUuid();
    atualizar_(tipo === 'comissao' ? 'Comissao' : 'Atletas', p._linha, { pin_hash: hashPin_(pin, salt), pin_salt: salt });
    registrar_(p.nome, 'criou senha', tipo);
  } finally { lock.releaseLock(); }
  limparTentativas_(tipo, id);
  return abrirSessao_(tipo, pessoa_(tipo, id));
}

/** Conta a tentativa ANTES de conferir: 5 erros = 15 min de bloqueio; 20 no dia = bloqueio até o dia seguinte. */
function contarTentativa_(tipo, id) {
  var cache = CacheService.getScriptCache(), ch = 'erro_' + tipo + '_' + id, chDia = 'erroDia_' + tipo + '_' + id + '_' + hoje_();
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var n = Number(cache.get(ch) || 0), d = Number(cache.get(chDia) || 0);
    if (n >= 5) throw new Error('Muitas tentativas erradas. Espere 15 minutos ou peça para a comissão resetar a senha.');
    if (d >= 20) throw new Error('Muitas tentativas hoje. Tente amanhã ou peça para a comissão resetar a senha.');
    cache.put(ch, String(n + 1), 900); cache.put(chDia, String(d + 1), 21600);
    return 4 - n;
  } finally { lock.releaseLock(); }
}

function limparTentativas_(tipo, id) { CacheService.getScriptCache().remove('erro_' + tipo + '_' + id); }

function entrar(tipo, id, pin) {
  tipo = tipo_(tipo);
  var p = pessoa_(tipo, id);
  if (!p.pin_hash) return { criarPin: true, tipo: tipo };
  var restantes = contarTentativa_(tipo, id);
  if (hashPin_(String(pin), String(p.pin_salt)) !== String(p.pin_hash)) {
    throw new Error('Senha incorreta. Tentativas restantes: ' + restantes + '.');
  }
  limparTentativas_(tipo, id);
  return abrirSessao_(tipo, p);
}

function abrirSessao_(tipo, p) {
  var sessao = { tipo: tipo === 'comissao' ? 'comissao' : 'atleta', id: String(p.id), nome: String(p.nome),
                 papel: tipo === 'comissao' ? String(p.papel || 'comissao') : 'atleta', funcao: String(p.funcao || '') };
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(sessao), 21600); // 6 h
  return { token: token, sessao: sessao };
}

function sair(token) { CacheService.getScriptCache().remove('s_' + token); return true; }

function sessao_(token, exige) {
  var s = token && CacheService.getScriptCache().get('s_' + token);
  if (!s) throw new Error('SESSAO_EXPIRADA');
  s = JSON.parse(s);
  if (exige === 'atleta' && s.tipo !== 'atleta') throw new Error('Área só do atleta.');
  if (exige === 'comissao' && s.tipo !== 'comissao') throw new Error('Área só da comissão.');
  if (exige === 'admin' && s.papel !== 'admin') throw new Error('Só o administrador (Head Coach) pode fazer isso.');
  return s;
}

/** Comissão: Cadu, Felipe e Yann resetam a senha de atleta; senha da comissão só o admin. */
function resetarPin(token, tipo, id) {
  var s = sessao_(token, 'comissao');
  if (tipo === 'comissao' && s.papel !== 'admin') throw new Error('Só o Head Coach reseta a senha da comissão.');
  tipo = tipo_(tipo);
  var p = pessoa_(tipo, id);
  atualizar_(tipo === 'comissao' ? 'Comissao' : 'Atletas', p._linha, { pin_hash: '', pin_salt: '' });
  limparTentativas_(tipo, id);
  registrar_(s.nome, 'resetou senha', p.nome);
  return 'Senha de ' + p.nome + ' apagada. No próximo acesso a pessoa cria uma nova.';
}

/* ============================================================ dados do atleta */

function atletaPublico_(a, cats, cfg) {
  var cat = categoriaPorNascimento(normalizaData_(a.nascimento), cfg.temporada, cats);
  return { id: String(a.id), nome: String(a.nome), apelido: String(a.apelido || ''), grupo: String(a.grupo || ''),
           sexo: String(a.sexo || ''), categoria: cat.rotulo, categoriaBase: cat.categoria, idade: cat.idade,
           foto: String(a.foto_mini || ''), seleto: sim_(a.seleto) };
}

function registrosDo_(nome, atletaId) {
  return ler_(nome).filter(function (l) { return String(l.atleta_id) === String(atletaId); }).map(function (l) {
    l.dia = diaTexto_(l.dia); l.carimbo = l.carimbo instanceof Date ? l.carimbo.getTime() : Number(new Date(l.carimbo)); return l;
  });
}

function situacaoHoje_(atletaId) {
  var dia = hoje_();
  var pre = registrosDo_('Pre', atletaId).filter(function (l) { return l.dia === dia; });
  var pos = registrosDo_('Pos', atletaId).filter(function (l) { return l.dia === dia; });
  return {
    dia: dia,
    pre: pre.map(function (l) { return String(l.sessao); }),
    pos: pos.map(function (l) { return String(l.sessao); }),
    hooperFeito: pre.some(function (l) { return l.hooper_total !== ''; }),
    // Painel libera no dia em que existe pelo menos um pré E um pós.
    painelLiberado: pre.length > 0 && pos.length > 0
  };
}

function inicioAtleta(token) {
  var s = sessao_(token, 'atleta');
  var cfg = cfg_();
  var a = pessoa_('atleta', s.id);
  return { perfil: atletaPublico_(a, categorias_(), cfg), hoje: situacaoHoje_(s.id), duracao: cfg.duracao, equipe: cfg.equipe, nomeSeleto: cfg.nomeSeleto };
}

function nota_(x, min, max, rotulo, opcional) {
  if ((x === '' || x === null || x === undefined) && opcional) return '';
  var n = Number(x);
  if (!isFinite(n) || n < min || n > max || Math.round(n) !== n) throw new Error(rotulo + ': escolha um valor de ' + min + ' a ' + max + '.');
  return n;
}

function sessaoValida_(x) {
  if (x !== 'Principal' && x !== 'Dobra') throw new Error('Escolha se é o treino principal ou a dobra.');
  return x;
}

var REGIOES = ['Trapézio/cervical', 'Peitoral', 'Abdômen', 'Costas', 'Lombar',
  'Ombro direito', 'Ombro esquerdo', 'Bíceps (braço) direito', 'Bíceps (braço) esquerdo', 'Cotovelo direito', 'Cotovelo esquerdo',
  'Antebraço direito', 'Antebraço esquerdo', 'Punho/mão direita', 'Punho/mão esquerda',
  'Quadril/virilha direita', 'Quadril/virilha esquerda', 'Glúteo direito', 'Glúteo esquerdo', 'Coxa anterior direita', 'Coxa anterior esquerda',
  'Posterior de coxa direita', 'Posterior de coxa esquerda', 'Joelho direito', 'Joelho esquerdo', 'Tíbia (canela) direita', 'Tíbia (canela) esquerda',
  'Panturrilha direita', 'Panturrilha esquerda', 'Tornozelo/pé direito', 'Tornozelo/pé esquerdo']; // mesmas regiões do mapa do App.html

function salvarPre(token, d) {
  var s = sessao_(token, 'atleta');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sessao = sessaoValida_(d.sessao);
    var hoje = situacaoHoje_(s.id);
    if (hoje.pre.indexOf(sessao) >= 0) throw new Error('Você já respondeu o pré-treino ' + (sessao === 'Dobra' ? 'da dobra' : 'do treino principal') + ' hoje.');
    var linha = { carimbo: new Date(), dia: hoje.dia, atleta_id: s.id, nome: s.nome, sessao: sessao,
                  psr: nota_(d.psr, 0, 10, 'Recuperação (PSR)'), obs: String(d.obs || '').slice(0, 500) };
    if (!hoje.hooperFeito) { // Hooper só uma vez por dia
      linha.sono = nota_(d.sono, 1, 7, 'Sono');
      linha.fadiga = nota_(d.fadiga, 1, 7, 'Fadiga');
      linha.estresse = nota_(d.estresse, 1, 7, 'Estresse');
      linha.dor_muscular = nota_(d.dor_muscular, 1, 7, 'Dor muscular');
      linha.hooper_total = linha.sono + linha.fadiga + linha.estresse + linha.dor_muscular;
      linha.humor = nota_(d.humor, 1, 7, 'Humor', true);
    }
    var dores = (d.dores || []).filter(function (x) { return REGIOES.indexOf(x.regiao) >= 0; }).slice(0, 10).map(function (x) {
      return { regiao: x.regiao, tipo: x.tipo === 'Articular' ? 'Articular' : (x.tipo === 'Muscular' ? 'Muscular' : 'Não sei'),
               nota: nota_(x.nota, 1, 10, 'Dor em ' + x.regiao) };
    });
    linha.tem_dor = dores.length ? 'SIM' : 'NAO';
    linha.dor_max = dores.length ? Math.max.apply(null, dores.map(function (x) { return x.nota; })) : 0;
    linha.dor_articular = dores.some(function (x) { return x.tipo === 'Articular'; }) ? 'SIM' : 'NAO';
    linha.dor_resumo = dores.map(function (x) { return x.regiao + ' (' + x.tipo.toLowerCase() + ', ' + x.nota + ')'; }).join('; ');
    linha.dor_json = JSON.stringify(dores);
    inserir_('Pre', linha);
  } finally { lock.releaseLock(); }
  return situacaoHoje_(s.id);
}

/** Duração no dia (componente 'Água' ou 'PF'): a ajustada pela comissão ou a padrão da Config. */
function duracaoDoDia_(dia, sessao, cfg, componente) {
  componente = componente === 'PF' ? 'PF' : 'Água';
  var l = ler_('Duracoes').filter(function (x) {
    return diaTexto_(x.dia) === dia && String(x.sessao) === sessao && (String(x.componente || 'Água') === componente);
  })[0];
  if (l) return Number(l.minutos);
  if (componente === 'PF') return cfg.duracaoPf[sessao];
  if (sessao === 'Principal' && cfg.principalSemana) return cfg.principalSemana[new Date(dia + 'T12:00:00Z').getUTCDay()];
  return cfg.duracao[sessao];
}

/** Quem muda cada duração: água = Head Coach; preparação física = Preparador Físico (o Head Coach pode as duas). */
function podeDuracao_(s, componente) {
  return s.papel === 'admin' || (componente === 'PF' ? s.funcao === 'Preparador Físico' : s.funcao === 'Head Coach');
}

function cargaTotal_(p) {
  var a = Number(p.carga_agua === '' || p.carga_agua === undefined ? Number(p.pse) * Number(p.duracao_min) : p.carga_agua) || 0;
  return a + (sim_(p.fez_pf) ? Number(p.carga_pf) || 0 : 0);
}

/** Muda a duração de um dia e recalcula a carga de quem já respondeu o pós. */
function ajustarDuracao(token, dia, sessao, componente, minutos) {
  var s = sessao_(token, 'comissao');
  sessao = sessaoValida_(sessao);
  componente = componente === 'PF' ? 'PF' : 'Água';
  if (!podeDuracao_(s, componente)) throw new Error(componente === 'PF' ? 'A duração da preparação física é com o Preparador Físico.' : 'A duração da água é com o Head Coach.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia)) || dia > hoje_()) throw new Error('Dia inválido.');
  var min = nota_(minutos, 0, 300, 'Duração (minutos)');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var l = ler_('Duracoes').filter(function (x) { return diaTexto_(x.dia) === dia && String(x.sessao) === sessao && String(x.componente || 'Água') === componente; })[0];
    if (l) atualizar_('Duracoes', l._linha, { minutos: min, alterado_por: s.nome, carimbo: new Date() });
    else inserir_('Duracoes', { dia: dia, sessao: sessao, componente: componente, minutos: min, alterado_por: s.nome, carimbo: new Date() });
    var n = 0;
    ler_('Pos').forEach(function (p) {
      if (diaTexto_(p.dia) !== dia || String(p.sessao) !== sessao) return;
      var m = {};
      if (componente === 'PF') { if (!sim_(p.fez_pf)) return; m.duracao_pf = min; m.carga_pf = Number(p.pse_pf) * min; p.carga_pf = m.carga_pf; }
      else { m.duracao_min = min; m.carga_agua = Number(p.pse) * min; p.carga_agua = m.carga_agua; }
      m.carga_ua = cargaTotal_(p);
      atualizar_('Pos', p._linha, m); n++;
    });
    registrar_(s.nome, 'ajustou duração', dia + ' ' + sessao + ' ' + componente + ' = ' + min + ' min (' + n + ' pós recalculados)');
  } finally { lock.releaseLock(); }
  return inicioComissao(token, dia);
}

function salvarPos(token, d) {
  var s = sessao_(token, 'atleta');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sessao = sessaoValida_(d.sessao);
    var hoje = situacaoHoje_(s.id);
    if (hoje.pos.indexOf(sessao) >= 0) throw new Error('Você já respondeu o pós-treino ' + (sessao === 'Dobra' ? 'da dobra' : 'do treino principal') + ' hoje.');
    var cfg = cfg_();
    var pse = nota_(d.pse, 0, 10, 'Esforço na água (PSE)');
    var dur = duracaoDoDia_(hoje.dia, sessao, cfg, 'Água'); // o atleta não informa duração: vem da comissão/Config
    var linha = { carimbo: new Date(), dia: hoje.dia, atleta_id: s.id, nome: s.nome, sessao: sessao,
                  pse: pse, duracao_min: dur, carga_agua: pse * dur, fez_pf: d.fezPf === true ? 'SIM' : 'NAO', obs: String(d.obs || '').slice(0, 500) };
    if (d.fezPf === true) {
      linha.pse_pf = nota_(d.psePf, 0, 10, 'Esforço na preparação física (PSE)');
      linha.duracao_pf = duracaoDoDia_(hoje.dia, sessao, cfg, 'PF');
      linha.carga_pf = linha.pse_pf * linha.duracao_pf;
    }
    linha.carga_ua = cargaTotal_(linha);
    inserir_('Pos', linha);
  } finally { lock.releaseLock(); }
  return situacaoHoje_(s.id);
}

/** Pacote de histórico de um atleta. incluirPrivadas = só para a comissão. */
function historico_(atletaId, incluirPrivadas, cfg) {
  var pre = registrosDo_('Pre', atletaId), pos = registrosDo_('Pos', atletaId), cmj = registrosDo_('CMJ', atletaId);
  var notas = registrosDo_('Diario', atletaId).filter(function (n) { return incluirPrivadas || sim_(n.visivel_atleta); });
  var limite = Utilities.formatDate(new Date(Date.now() - 41 * 864e5), TZ, 'yyyy-MM-dd');
  var corta = function (l) { return l.dia >= limite; };
  var limpa = function (l) { var o = {}; Object.keys(l).forEach(function (k) { if (k !== '_linha' && k !== 'dor_json') o[k] = l[k] instanceof Date ? l[k].getTime() : l[k]; }); return o; };
  return {
    pre: pre.filter(corta).map(limpa),
    pos: pos.filter(corta).map(limpa),
    cmj: cmj.slice(-12).map(limpa),
    notas: notas.slice(-30).reverse().map(function (n) {
      var o = { id: String(n.id), dia: n.dia, autor: String(n.autor), funcao: String(n.funcao), area: String(n.area), texto: String(n.texto) };
      if (incluirPrivadas) { o.visivel = sim_(n.visivel_atleta); o.autorId = String(n.autor_id); o.tema = String(n.tema || ''); o.encaminhar = String(n.encaminhar || ''); o.hora = Utilities.formatDate(new Date(n.carimbo), TZ, 'HH:mm'); }
      return o;
    }),
    semaforo: incluirPrivadas ? avaliarAtleta(pre, cmj, hoje_(), cfg) : null, // o atleta não recebe o semáforo
    carga: resumoCarga(pos, hoje_())
  };
}

function painelAtleta(token) {
  var s = sessao_(token, 'atleta');
  var hoje = situacaoHoje_(s.id);
  if (!hoje.painelLiberado) throw new Error('PAINEL_BLOQUEADO');
  var cfg = cfg_();
  var h = historico_(s.id, false, cfg); // nunca as anotações "só comissão"
  return { perfil: atletaPublico_(pessoa_('atleta', s.id), categorias_(), cfg), hoje: hoje, hist: h };
}

function salvarFoto(token, dataUrlGrande, dataUrlMini) {
  var s = sessao_(token, 'atleta');
  var ok = /^data:image\/jpeg;base64,[A-Za-z0-9+\/]+=*$/;
  if (!ok.test(dataUrlMini) || dataUrlMini.length > 40000) throw new Error('Miniatura inválida.');
  if (!ok.test(dataUrlGrande) || dataUrlGrande.length > 900000) throw new Error('Foto grande demais.');
  var cfg = cfg_();
  var a = pessoa_('atleta', s.id);
  var blob = Utilities.newBlob(Utilities.base64Decode(dataUrlGrande.split(',')[1]), 'image/jpeg', 'foto-' + a.id + '.jpg');
  var arq = DriveApp.getFolderById(cfg.pastaFotos).createFile(blob);
  if (a.foto_arquivo) { try { DriveApp.getFileById(String(a.foto_arquivo)).setTrashed(true); } catch (e) {} }
  atualizar_('Atletas', a._linha, { foto_mini: dataUrlMini, foto_arquivo: arq.getId() });
  return dataUrlMini;
}

/* ============================================================ comissão */

function inicioComissao(token, dia) {
  var s = sessao_(token, 'comissao');
  var cfg = cfg_(), cats = categorias_();
  dia = /^\d{4}-\d{2}-\d{2}$/.test(String(dia)) ? dia : hoje_();
  var atletas = ler_('Atletas').filter(function (a) { return sim_(a.ativo); });
  var porAtleta = function (nome) {
    var m = {};
    ler_(nome).forEach(function (l) {
      l.dia = diaTexto_(l.dia); l.carimbo = l.carimbo instanceof Date ? l.carimbo.getTime() : Number(new Date(l.carimbo));
      (m[l.atleta_id] = m[l.atleta_id] || []).push(l);
    });
    return m;
  };
  var pre = porAtleta('Pre'), pos = porAtleta('Pos'), cmj = porAtleta('CMJ');
  var notasHoje = ler_('Diario').filter(function (n) { return diaTexto_(n.dia) === dia; }).length;
  var minhaArea = areaDaFuncao_(s.funcao), seteDias = somaDias_(hoje_(), -6);
  var paraMim = ler_('Diario').filter(function (n) { return String(n.encaminhar) === minhaArea && diaTexto_(n.dia) >= seteDias && String(n.autor_id) !== s.id; }).length;
  var lista = atletas.map(function (a) {
    var id = String(a.id), p = pre[id] || [], q = pos[id] || [];
    var o = atletaPublico_(a, cats, cfg);
    o.semaforo = avaliarAtleta(p, cmj[id] || [], dia, cfg);
    o.preHoje = p.filter(function (l) { return l.dia === dia; }).map(function (l) { return String(l.sessao); });
    o.posHoje = q.filter(function (l) { return l.dia === dia; }).map(function (l) { return String(l.sessao); });
    o.carga = resumoCarga(q, dia);
    o.temPin = !!a.pin_hash;
    return o;
  });
  return { sessao: s, dia: dia, hoje: hoje_(), atletas: lista, grupos: cfg.grupos, notasHoje: notasHoje, paraMim: paraMim, minhaArea: minhaArea, equipe: cfg.equipe, nomeSeleto: cfg.nomeSeleto,
           duracao: { Principal: duracaoDoDia_(dia, 'Principal', cfg, 'Água'), Dobra: duracaoDoDia_(dia, 'Dobra', cfg, 'Água') },
           duracaoPf: { Principal: duracaoDoDia_(dia, 'Principal', cfg, 'PF'), Dobra: duracaoDoDia_(dia, 'Dobra', cfg, 'PF') },
           podeAgua: podeDuracao_(s, 'Água'), podePf: podeDuracao_(s, 'PF') };
}

function fichaAtleta(token, atletaId) {
  sessao_(token, 'comissao');
  var cfg = cfg_();
  return { perfil: atletaPublico_(pessoa_('atleta', atletaId), categorias_(), cfg), hist: historico_(atletaId, true, cfg), hoje: situacaoHoje_(atletaId) };
}

/* ---------------- Diário de bordo (como no SIM 1: profissional, área, atleta ou equipe toda, tema, observação, encaminhar para) */
var DIARIO_AREAS = ['Água', 'Preparação Física', 'Fisioterapia'];
var DIARIO_TEMAS = ['Técnica', 'Carga / fadiga', 'Dor / lesão', 'Comportamento', 'Outro'];
var DIARIO_ENCAMINHAR = ['Ninguém', 'Água', 'Preparação Física', 'Fisioterapia'];

function areaDaFuncao_(funcao) {
  return { 'Preparador Físico': 'Preparação Física', 'Fisioterapeuta': 'Fisioterapia' }[String(funcao)] || 'Água';
}

/** Registro no diário. atletaId = id do atleta ou 'EQUIPE' (equipe toda; nunca aparece para atleta). */
function salvarAnotacao(token, d) {
  var s = sessao_(token, 'comissao');
  var equipe = d.atletaId === 'EQUIPE';
  var a = equipe ? { id: 'EQUIPE', nome: 'Equipe toda' } : pessoa_('atleta', d.atletaId);
  var texto = String(d.texto || '').trim().slice(0, 2000);
  if (!texto) throw new Error('Escreva a observação.');
  if (DIARIO_TEMAS.indexOf(d.tema) < 0) throw new Error('Marque o tema.');
  inserir_('Diario', { id: Utilities.getUuid().slice(0, 8), carimbo: new Date(), dia: hoje_(), atleta_id: a.id, nome: a.nome,
    autor_id: s.id, autor: s.nome, funcao: s.funcao, area: DIARIO_AREAS.indexOf(d.area) >= 0 ? d.area : areaDaFuncao_(s.funcao),
    tema: d.tema, texto: texto, encaminhar: DIARIO_ENCAMINHAR.indexOf(d.encaminhar) >= 0 ? d.encaminhar : 'Ninguém',
    visivel_atleta: !equipe && d.visivel === true ? 'SIM' : 'NAO' }); // padrão: só comissão
  return true;
}

/** Quem escreveu (ou o admin) pode trocar a visibilidade ou apagar. */
function alterarAnotacao(token, notaId, acao) {
  var s = sessao_(token, 'comissao');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    delete MEMO_.Diario;
    var n = ler_('Diario').filter(function (l) { return String(l.id) === String(notaId); })[0];
    if (!n) throw new Error('Registro não encontrado.');
    if (String(n.autor_id) !== s.id && s.papel !== 'admin') throw new Error('Só quem escreveu (ou o Head Coach) pode mudar este registro.');
    if (acao === 'apagar') { aba_('Diario').deleteRow(n._linha); delete MEMO_.Diario; registrar_(s.nome, 'apagou registro do diário', n.nome); }
    else if (String(n.atleta_id) !== 'EQUIPE') atualizar_('Diario', n._linha, { visivel_atleta: sim_(n.visivel_atleta) ? 'NAO' : 'SIM' });
  } finally { lock.releaseLock(); }
  return true;
}

/** Lista do diário (60 dias). filtro: { atleta: id | 'EQUIPE' | '', paraMim: bool }. */
function listarDiario(token, filtro) {
  var s = sessao_(token, 'comissao');
  filtro = filtro || {};
  var minha = areaDaFuncao_(s.funcao), limite = somaDias_(hoje_(), -60);
  var itens = ler_('Diario').map(function (n) { n.dia = diaTexto_(n.dia); return n; }).filter(function (n) {
    if (n.dia < limite) return false;
    if (filtro.atleta && String(n.atleta_id) !== String(filtro.atleta)) return false;
    if (filtro.paraMim && String(n.encaminhar) !== minha) return false;
    return true;
  }).sort(function (a, b) { return new Date(b.carimbo) - new Date(a.carimbo); }).slice(0, 200).map(function (n) {
    return { id: String(n.id), dia: n.dia, hora: Utilities.formatDate(new Date(n.carimbo), TZ, 'HH:mm'), atletaId: String(n.atleta_id), nome: String(n.nome),
      autor: String(n.autor), autorId: String(n.autor_id), funcao: String(n.funcao), area: String(n.area), tema: String(n.tema || ''),
      texto: String(n.texto), encaminhar: String(n.encaminhar || 'Ninguém'), visivel: sim_(n.visivel_atleta) };
  });
  return { itens: itens, minhaArea: minha };
}

function salvarCmj(token, d) {
  var s = sessao_(token, 'comissao');
  var a = pessoa_('atleta', d.atletaId);
  if (!sim_(a.seleto)) throw new Error('O CMJ é só para quem está no grupo ' + cfg_().nomeSeleto + '.');
  var brutos = [d.s1, d.s2, d.s3].map(function (x) { var n = x === '' || x == null ? NaN : Number(String(x).replace(',', '.')); return isFinite(n) && n > 5 && n < 90 ? n : ''; });
  var saltos = brutos.filter(function (x) { return x !== ''; });
  if (saltos.length < 2) throw new Error('Lance pelo menos 2 saltos válidos (em cm, entre 5 e 90).');
  var media = Math.round(saltos.reduce(function (x, y) { return x + y; }, 0) / saltos.length * 10) / 10;
  inserir_('CMJ', { carimbo: new Date(), dia: hoje_(), atleta_id: a.id, nome: a.nome, salto1: brutos[0], salto2: brutos[1],
    salto3: brutos[2], media: media, melhor: Math.max.apply(null, saltos), lancado_por: s.nome });
  return { media: media, melhor: Math.max.apply(null, saltos), nome: a.nome };
}

/* ============================================================ administração (só Head Coach) */

function adminDados(token) {
  sessao_(token, 'admin');
  var cfg = cfg_(), cats = categorias_();
  return {
    atletas: ler_('Atletas').map(function (a) {
      var o = atletaPublico_(a, cats, cfg);
      o.nascimento = diaTexto_(a.nascimento); o.ativo = sim_(a.ativo); o.temPin = !!a.pin_hash; return o;
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt'); }),
    comissao: ler_('Comissao').map(function (c) { return { id: String(c.id), nome: String(c.nome), funcao: String(c.funcao), papel: String(c.papel), temPin: !!c.pin_hash }; }),
    config: ler_('Config').filter(function (l) { return l.chave !== 'PASTA_FOTOS_ID'; }).map(function (l) { return { chave: String(l.chave), valor: String(l.valor), explicacao: String(l.explicacao) }; }),
    categorias: cats, temporada: cfg.temporada, grupos: cfg.grupos, nomeSeleto: cfg.nomeSeleto
  };
}

function normalizaNome_(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Aceita 2009-05-01, 01/05/2009, 1/5/2009 ou número de data do Excel. Devolve yyyy-MM-dd ou ''. */
function normalizaData_(x) {
  if (x instanceof Date) return Utilities.formatDate(x, TZ, 'yyyy-MM-dd');
  var s = String(x || '').trim();
  var m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return validaData_(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})(\s.*)?$/))) return validaData_(+m[3], +m[2], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) { // número serial do Excel
    var d = new Date(Math.round((Number(s) - 25569) * 864e5));
    return validaData_(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return '';
}

function validaData_(a, m, d) {
  var dt = new Date(Date.UTC(a, m - 1, d));
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  if (a < 1940 || a > Number(Utilities.formatDate(new Date(), TZ, 'yyyy'))) return '';
  return a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
}

function normalizaSexo_(x) {
  var s = normalizaNome_(x).replace(/[^a-z]/g, '');
  if (['f', 'fem', 'feminino', 'mulher', 'menina'].indexOf(s) >= 0) return 'F';
  if (['m', 'masc', 'masculino', 'homem', 'menino'].indexOf(s) >= 0) return 'M';
  return '';
}

function proximoId_(atletas) {
  var max = 0;
  atletas.forEach(function (a) { var n = Number(String(a.id).replace(/\D/g, '')); if (n > max) max = n; });
  return 'A' + ('000' + (max + 1)).slice(-3);
}

function salvarAtleta(token, d) {
  var s = sessao_(token, 'admin');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var cfg = cfg_();
    var nome = String(d.nome || '').replace(/\s+/g, ' ').trim();
    if (nome.length < 3) throw new Error('Informe o nome completo.');
    var nasc = normalizaData_(d.nascimento);
    if (!nasc) throw new Error('Data de nascimento inválida (use dd/mm/aaaa).');
    var sexo = normalizaSexo_(d.sexo);
    if (!sexo) throw new Error('Informe o sexo (F ou M).');
    var grupo = cfg.grupos.indexOf(d.grupo) >= 0 ? d.grupo : '';
    var todos = ler_('Atletas');
    var dup = todos.filter(function (a) { return normalizaNome_(a.nome) === normalizaNome_(nome) && String(a.id) !== String(d.id || ''); })[0];
    if (dup) throw new Error('Já existe um atleta com esse nome (' + dup.nome + ').');
    var dados = { nome: nome, apelido: String(d.apelido || '').trim(), nascimento: nasc, sexo: sexo, grupo: grupo, ativo: d.ativo === false ? 'NAO' : 'SIM' };
    if (d.id) {
      var a = todos.filter(function (x) { return String(x.id) === String(d.id); })[0];
      if (!a) throw new Error('Atleta não encontrado.');
      atualizar_('Atletas', a._linha, dados);
      registrar_(s.nome, 'editou atleta', nome);
    } else {
      dados.id = proximoId_(todos); dados.criado_em = new Date();
      inserir_('Atletas', dados);
      registrar_(s.nome, 'cadastrou atleta', nome);
    }
  } finally { lock.releaseLock(); }
  return adminDados(token);
}

/** Exclui o cadastro do atleta (só o Head Coach). As respostas já gravadas ficam nas abas Pre, Pos, CMJ e Diario. */
function excluirAtleta(token, atletaId) {
  var s = sessao_(token, 'admin');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = ler_('Atletas').filter(function (x) { return String(x.id) === String(atletaId); })[0];
    if (!a) throw new Error('Atleta não encontrado.');
    aba_('Atletas').deleteRow(a._linha);
    delete MEMO_.Atletas;
    registrar_(s.nome, 'excluiu atleta', a.id + ' ' + a.nome);
  } finally { lock.releaseLock(); }
  return adminDados(token);
}

/**
 * Importação de planilha (lida no navegador). linhas = [{nome, apelido, nascimento, sexo, grupo}].
 * confirmar=false → só a prévia. confirmar=true → grava os novos; quem já existe (mesmo nome) é ignorado.
 */
function importarAtletas(token, linhas, confirmar) {
  var s = sessao_(token, 'admin');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var cfg = cfg_(), cats = categorias_();
    var todos = ler_('Atletas');
    var vistos = {};
    todos.forEach(function (a) { vistos[normalizaNome_(a.nome)] = 'já cadastrado'; });
    var previa = (linhas || []).slice(0, 300).map(function (l, i) {
      var nome = String(l.nome || '').replace(/\s+/g, ' ').trim();
      var nasc = normalizaData_(l.nascimento);
      var sexo = normalizaSexo_(l.sexo);
      var grupo = String(l.grupo || '').trim();
      var gOk = '';
      cfg.grupos.forEach(function (g) { if (normalizaNome_(g) === normalizaNome_(grupo)) gOk = g; });
      var r = { linha: i + 2, nome: nome, apelido: String(l.apelido || '').trim(), nascimento: nasc, sexo: sexo, grupo: gOk, situacao: 'novo', aviso: '' };
      if (nome.length < 3) { r.situacao = 'erro'; r.aviso = 'Sem nome'; }
      else if (!nasc) { r.situacao = 'erro'; r.aviso = 'Data de nascimento inválida: "' + String(l.nascimento || '') + '"'; }
      else if (!sexo) { r.situacao = 'erro'; r.aviso = 'Sexo inválido (use F ou M)'; }
      else if (vistos[normalizaNome_(nome)]) { r.situacao = 'duplicado'; r.aviso = vistos[normalizaNome_(nome)] === 'já cadastrado' ? 'Já cadastrado: não será importado' : 'Repetido na planilha'; }
      if (r.situacao === 'novo') {
        vistos[normalizaNome_(nome)] = 'repetido';
        if (grupo && !gOk) r.aviso = 'Grupo "' + grupo + '" não existe: ficará sem grupo';
        r.categoria = categoriaPorNascimento(nasc, cfg.temporada, cats).rotulo;
      }
      return r;
    });
    if (!confirmar) return { previa: previa };
    var novos = previa.filter(function (r) { return r.situacao === 'novo'; });
    var base = todos.slice();
    var sh = aba_('Atletas');
    var matriz = novos.map(function (r) {
      var id = proximoId_(base); base.push({ id: id });
      var o = { id: id, nome: r.nome, apelido: r.apelido, nascimento: r.nascimento, sexo: r.sexo, grupo: r.grupo, ativo: 'SIM', criado_em: new Date() };
      return ABAS.Atletas.map(function (c) { return o[c] === undefined ? '' : txt_(o[c]); });
    });
    if (matriz.length) sh.getRange(sh.getLastRow() + 1, 1, matriz.length, ABAS.Atletas.length).setValues(matriz);
    delete MEMO_.Atletas;
    registrar_(s.nome, 'importou atletas', matriz.length + ' novos');
    return { importados: matriz.length, ignorados: previa.length - matriz.length, dados: adminDados(token) };
  } finally { lock.releaseLock(); }
}

var CONFIG_EDITAVEL = ['NOME_EQUIPE', 'NOME_GRUPO_SELETO', 'TEMPORADA', 'GRUPOS', 'DURACAO_PRINCIPAL_SEG', 'DURACAO_PRINCIPAL_TER', 'DURACAO_PRINCIPAL_QUA', 'DURACAO_PRINCIPAL_QUI', 'DURACAO_PRINCIPAL_SEX', 'DURACAO_PRINCIPAL_SAB', 'DURACAO_PRINCIPAL_DOM', 'DURACAO_DOBRA', 'DURACAO_PF_PRINCIPAL', 'DURACAO_PF_DOBRA', 'JANELA_DIAS', 'MIN_RESPOSTAS',
  'HOOPER_ITEM_ALERTA', 'PSR_VERMELHO', 'PSR_AMARELO', 'DOR_FORTE', 'CMJ_NO_SEMAFORO', 'CMJ_QUEDA_PCT'];

function salvarConfig(token, pares) {
  var s = sessao_(token, 'admin');
  Object.keys(pares || {}).forEach(function (k) {
    if (CONFIG_EDITAVEL.indexOf(k) >= 0) gravarConfig_(k, String(pares[k]).slice(0, 200));
  });
  registrar_(s.nome, 'alterou configurações', Object.keys(pares || {}).join(', '));
  return adminDados(token);
}

/** Grupo seleto (pré-temporada): só o Head Coach inclui ou tira. O histórico de CMJ fica guardado. */
function definirSeleto(token, atletaId, dentro, dia) {
  var s = sessao_(token, 'admin');
  var a = pessoa_('atleta', atletaId);
  atualizar_('Atletas', a._linha, { seleto: dentro ? 'SIM' : 'NAO' });
  registrar_(s.nome, dentro ? 'incluiu no grupo seleto' : 'tirou do grupo seleto', a.nome);
  return inicioComissao(token, dia || hoje_());
}

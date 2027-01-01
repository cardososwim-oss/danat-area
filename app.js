// DANAT · Área do aluno — app dos masters (aluno + painel do Treinador Cadu)
// Dados no Supabase (ver supabase/schema.sql). Treinos publicados a partir do mesmo JSON do PDF semanal.
(() => {
'use strict';
const CFG = window.DANAT_CONFIG || {};
const raiz = document.getElementById('raiz');

// ---------- Constantes ----------
const SESSOES = {
  'muito leve':  { curto: 'Muito leve',  cor: '#2e9e4f', nivel: 1 },
  'leve':        { curto: 'Leve',        cor: '#8bbf2a', nivel: 2 },
  'moderada':    { curto: 'Moderada',    cor: '#e9b10e', nivel: 3 },
  'forte':       { curto: 'Forte',       cor: '#e8661c', nivel: 4 },
  'muito forte': { curto: 'Muito forte', cor: '#d62828', nivel: 5 }
};
// Mesma escala de PSE do SIM 2 (CR-10 de Foster, 0 a 10)
const PSE_ROT = { 0: 'Repouso', 1: 'Muito, muito fácil', 2: 'Fácil', 3: 'Moderado', 4: 'Um pouco difícil', 5: 'Difícil', 6: 'Entre difícil e muito difícil', 7: 'Muito difícil', 8: 'Entre muito difícil e máximo', 9: 'Quase máximo', 10: 'Máximo: não dava para mais nada' };
const PSE_COR = v => ['#2e9e4f','#2e9e4f','#5fae3c','#8bbf2a','#c4c21b','#e9b10e','#eb8e14','#e8661c','#e04a20','#d93a24','#d62828'][v];
const ERROS = {
  codigo_invalido: 'Usuário ou código de convite errado. Confira com o Treinador Cadu.',
  usuario_nao_encontrado: 'Usuário não encontrado. Confira com o Treinador Cadu.',
  ja_ativado: 'Este usuário já fez o primeiro acesso. Use "Entrar".',
  conta_nao_confere: 'Não foi possível ligar a conta. Fale com o Treinador Cadu.',
  so_treinador: 'Só o treinador pode fazer isso.',
  conta_de_aluno: 'Esta conta é de aluno.',
  treino_invalido: 'Treino não encontrado nesta semana.',
  'Invalid login credentials': 'Usuário ou PIN incorreto.',
  'duplicate key': 'Esse usuário já existe.',
  'User already registered': 'Este usuário já tem conta. Use "Entrar".'
};
const msgErro = e => { if (e && e.amigavel) return e.message; const m = (e && (e.message || e.error_description)) || String(e); for (const k in ERROS) if (m.includes(k)) return ERROS[k]; return 'Algo deu errado: ' + m; };

// ---------- Utilidades ----------
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const fmt = n => Number(n).toLocaleString('pt-BR');
const sess = t => SESSOES[t.sessao] || SESSOES.moderada;
const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const COLS_ALUNO = 'id,nome,usuario,ativo,user_id,acesso_n,consentimento_em,criado_em,codigo';
const pinSenha = pin => 'dn-' + pin; // senha interna mínima de 6 caracteres no Supabase
function metros(it) {
  if (typeof it.metros === 'number') return it.metros;
  const m = String(it.texto || '').match(/^(?:(\d+)\s*(?:x|tiros? de)\s*)?(\d+)\s*m?\b/i);
  if (!m || /^\d+\s+a\s+\d+/.test(it.texto) || /segundo/i.test(it.texto.slice(0, 20))) return null;
  return (m[1] ? +m[1] : 1) * +m[2];
}
function metragem(t) {
  let total = 0; const fora = [];
  (t.blocos || []).forEach(b => (b.itens || []).forEach(it => { const v = metros(it);
    if (v == null) fora.push(String(it.texto).split(/[.(,]/)[0].trim().split(/\s+/).slice(0, 6).join(' ').toLowerCase()); else total += v; }));
  return { total, fora };
}
const metrSemana = (sem, regs) => sem.treinos.reduce((s, t, i) => s + (regs[i] && !t.semMetragem ? metragem(t).total : 0), 0);
const cargaDe = regs => Object.values(regs).reduce((s, r) => s + (r.minutos ? r.pse * r.minutos : 0), 0);
const quando = iso => new Date(iso).toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dataCurta = iso => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
function toast(msg, cor) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; if (cor) d.style.background = cor;
  document.body.appendChild(d); setTimeout(() => d.remove(), 2800);
}
function ocupado(btn, sim) { if (!btn) return; btn.disabled = sim; btn.style.opacity = sim ? .6 : ''; }

// ---------- Supabase ----------
const configurado = CFG.SUPABASE_URL && !/COLE_AQUI/.test(CFG.SUPABASE_URL);
const sb = configurado ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
async function rpc(nome, args) { const { data, error } = await sb.rpc(nome, args || {}); if (error) throw error; return data; }
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }

// ---------- Estado ----------
const E = {
  papel: null,          // 'aluno' | 'treinador'
  aluno: null,          // linha de alunos (aluno logado)
  semanas: [],          // aluno: suas semanas (mais nova primeiro)
  regs: {},             // aluno: semana_id -> { idx: registro }
  semIdx: 0,            // aluno: qual semana está aberta
  tela: 'semana', aberto: null, folha: null,
  login: { aba: 'entrar', treinador: false, erro: '', ok: '' },
  // treinador
  T: { alunos: [], semanas: [], regs: [], codigo: '', aba: 'semana', alunoSel: null, pub: [], confirmar: null, cfg: {}, cob: {}, pags: [], st: {}, editVal: null },
  mens: null, pix: false
};

// ---------- Ícones ----------
const LOGO = '<img src="logo-negativa.svg" alt="DANAT Assessoria" class="logo">';
const ICON = {
  treinos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 16c2 0 2-1.5 4-1.5S8 16 10 16s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5"/><path d="M2 20c2 0 2-1.5 4-1.5S8 20 10 20s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5"/><circle cx="15" cy="6" r="2"/><path d="M5 12l4-4 3 2 2-2"/></svg>',
  hist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  alunos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4a3 3 0 010 6M21 20c0-2.6-1.6-4.8-4-5.6"/></svg>',
  mens: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 9.5v.01M18 15.5v.01"/></svg>',
  pub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>'
};


// ================= MENSALIDADE (Pix, dia de vencimento, bloqueio) =================
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesDe = iso => MESES[+String(iso).slice(5, 7) - 1] || '';
const mesAno = iso => mesDe(iso) + '/' + String(iso).slice(0, 4);
const diaMes = iso => String(iso).slice(8, 10) + '/' + String(iso).slice(5, 7);
const maisDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const hojePV = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10); // Porto Velho (UTC-4)
const ST_MENS = {
  isento:     { txt: 'Sem cobrança', cor: '#8a96a8' },
  em_dia:     { txt: 'Em dia',       cor: '#2e9e4f' },
  vencendo:   { txt: 'Vence logo',   cor: '#e9b10e' },
  vence_hoje: { txt: 'Vence hoje',   cor: '#e8661c' },
  pendente:   { txt: 'Pendente',     cor: '#e8661c' },
  bloqueado:  { txt: 'Bloqueado',    cor: '#d62828' }
};
// Código Pix "copia e cola" (BR Code estático do Banco Central) com o valor da mensalidade
function crc16(t) { let c = 0xFFFF; for (let i = 0; i < t.length; i++) { c ^= t.charCodeAt(i) << 8; for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c.toString(16).toUpperCase().padStart(4, '0'); }
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
const pixTxt = (t, n) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, n);
function pixCodigo(M) {
  const txid = ('DANAT' + String(M.competencia || '').slice(0, 7) + (M.usuario || '')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 25) || '***';
  const p = tlv('00', '01') + tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', M.pix_chave)) + tlv('52', '0000') + tlv('53', '986')
    + (Number(M.valor) > 0 ? tlv('54', Number(M.valor).toFixed(2)) : '') + tlv('58', 'BR')
    + tlv('59', pixTxt(M.pix_nome_qr || M.pix_nome, 25) || 'DANAT') + tlv('60', pixTxt(M.pix_cidade, 15) || 'PORTO VELHO')
    + tlv('62', tlv('05', txid)) + '6304';
  return p + crc16(p);
}
function qrSvg(txt) { const qr = window.qrcode(0, 'M'); qr.addData(txt); qr.make(); return qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true, alt: 'QR Code do Pix' }); }
const chaveBonita = k => { const d = String(k || '').replace(/\D/g, ''); return /^\+55\d{10,11}$/.test(k || '') ? `(${d.slice(2, 4)}) ${d.slice(4, -4)}-${d.slice(-4)}` : k; };
function waLink(M) {
  const tel = String(CFG.CONTATO || '').replace(/\D/g, '').slice(0, 11);
  const txt = `Oi, Cadu! Paguei a mensalidade de ${mesDe(M.competencia)} (${brl(M.valor)}) pelo Pix. Segue o comprovante. ${E.aluno ? E.aluno.nome : ''}`;
  return tel ? `https://wa.me/55${tel}?text=${encodeURIComponent(txt)}` : '#';
}
function frasMens(M) {
  const mes = mesDe(M.competencia), ult = diaMes(maisDias(M.corte, -1));
  if (M.status === 'vencendo') return `Sua mensalidade de ${mes} vence dia ${diaMes(M.vencimento)}${M.dias === 1 ? ' (amanhã)' : ` (em ${M.dias} dias)`}.`;
  if (M.status === 'vence_hoje') return `Sua mensalidade de ${mes} vence hoje.`;
  if (M.status === 'pendente') return M.liberado_ate && M.liberado_ate >= M.hoje && M.hoje >= M.corte
    ? `A mensalidade de ${mes} venceu dia ${diaMes(M.vencimento)}. O Treinador Cadu liberou seu acesso até ${diaMes(M.liberado_ate)}.`
    : `A mensalidade de ${mes} venceu dia ${diaMes(M.vencimento)}. Pague até ${ult} para não perder o acesso aos treinos.`;
  if (M.status === 'bloqueado') return `A mensalidade de ${mes} venceu dia ${diaMes(M.vencimento)} e o acesso aos treinos foi pausado. Assim que o pagamento for confirmado, tudo volta ao normal.`;
  return '';
}
function blocoPix(M) {
  const aviso = M.aviso_pago_em ? `<p class="sub pixAviso">Você avisou que pagou em ${esc(dataCurta(M.aviso_pago_em))}. Falta o Treinador Cadu confirmar.</p>` : '';
  if (!M.pix_chave) return `<p class="sub">Para pagar, fale com o Treinador Cadu: ${esc(CFG.CONTATO || '')}</p>`;
  const cod = pixCodigo(M);
  return `<div class="pix">
    <div class="pixValor"><span>Mensalidade de ${esc(mesDe(M.competencia))}</span><b>${brl(M.valor)}</b>${M.abertos > 1 ? `<small>${M.abertos} mensalidades em aberto</small>` : ''}</div>
    <div class="qr">${qrSvg(cod)}</div>
    <p class="sub" style="text-align:center">Abra o app do seu banco, escolha Pix e leia o QR Code, ou copie o código.</p>
    <button class="btn" type="button" data-a="copiarPix">Copiar código Pix</button>
    <p class="sub" style="text-align:center">Chave (celular): <b>${esc(chaveBonita(M.pix_chave))}</b><br>${esc(M.pix_nome || '')}</p>
    ${aviso}
    <a class="btn sec" href="${esc(waLink(M))}" target="_blank" rel="noopener" data-a="jaPaguei">Já paguei · mandar comprovante</a>
  </div>`;
}
function bannerMens() {
  const M = E.mens; if (!M || !['vencendo', 'vence_hoje', 'pendente'].includes(M.status)) return '';
  const forte = M.status === 'pendente';
  return `<section class="card mens${forte ? ' forte' : ''}"><div><b>${forte ? 'Pagamento pendente' : 'Mensalidade'}</b><p>${esc(frasMens(M))}</p></div>
    <button class="mini" data-a="abrirPix">Pagar com Pix</button></section>`;
}
function cardMensHist() {
  const M = E.mens; if (!M || M.status === 'isento') return '';
  const s = ST_MENS[M.status] || ST_MENS.em_dia;
  return `<section class="card"><div class="linha"><h2 style="margin:0">Mensalidade</h2><span class="pill" style="background:${s.cor}">${s.txt}</span></div>
    <p class="sub" style="margin-top:6px">${M.status === 'em_dia' ? `Tudo certo. Próximo vencimento: ${diaMes(M.vencimento)} (${brl(M.valor)}).` : esc(frasMens(M))}</p>
    ${M.status === 'em_dia' ? '' : '<button class="btn sec" style="margin-top:10px" data-a="abrirPix">Pagar com Pix</button>'}</section>`;
}
function vPixFolha() {
  return `<div class="veu" data-a="fecharPix"><div class="folha" role="dialog" aria-label="Pagar mensalidade"><h2 style="margin:0">Pagar com Pix</h2>
    <p class="sub">${esc(frasMens(E.mens))}</p>${blocoPix(E.mens)}<button class="btn sec" type="button" data-a="fecharPix">Fechar</button></div></div>`;
}
function vBloqueado() {
  return `<header class="topo"><div class="marca">${LOGO}<button class="sair" data-a="sair">Sair</button></div>
    <p class="ola">Olá, ${esc(E.aluno.nome)}</p><h1>Pagamento pendente</h1></header>
  <main><section class="card"><p style="margin-top:0">${esc(frasMens(E.mens))}</p>${blocoPix(E.mens)}</section>
    <p class="sub" style="text-align:center">Dúvidas? ${esc(CFG.CONTATO || '')}</p></main>`;
}

// ----- Treinador: gestão das mensalidades
async function carregarCobranca() {
  const T = E.T;
  try {
    const [cfg, cas, pags, st] = await Promise.all([
      q(sb.from('cobranca_config').select('*').eq('id', 1)),
      q(sb.from('cobranca_alunos').select('*')),
      q(sb.from('pagamentos').select('*').order('competencia', { ascending: false }).limit(2000)),
      rpc('painel_cobranca')
    ]);
    T.cfg = cfg[0] || {}; T.cob = {}; cas.forEach(c => T.cob[c.aluno_id] = c); T.pags = pags; T.st = st || {}; T.cobErro = '';
  } catch (e) { T.cobErro = msgErro(e); T.cfg = T.cfg || {}; T.cob = T.cob || {}; T.pags = T.pags || []; T.st = T.st || {}; }
}
// Primeira cobrança de um aluno novo: o próximo dia de vencimento que ainda vai chegar
function primeiraCompetencia() {
  const h = hojePV(), dia = E.T.cfg.dia_venc || 25, d = new Date(h.slice(0, 7) + '-01T12:00:00');
  if (+h.slice(8, 10) > dia) d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 7) + '-01';
}
function vTreMens() {
  const T = E.T, C = T.cfg || {}, h = hojePV(), mesAtual = h.slice(0, 7) + '-01';
  const ativos = T.alunos.filter(a => a.ativo);
  const sts = ativos.map(a => (T.st[a.id] || {}).status || 'isento');
  const recebido = T.pags.filter(p => p.competencia === mesAtual).reduce((s, p) => s + Number(p.valor || 0), 0);
  const previsto = ativos.reduce((s, a) => s + Number((T.cob[a.id] || {}).valor || 0), 0);
  const n = k => sts.filter(x => x === k).length;
  const avisos = ativos.filter(a => (T.st[a.id] || {}).aviso_pago_em);
  const linhas = ativos.map(a => {
    const S = T.st[a.id] || { status: 'isento' }, c = T.cob[a.id] || {}, st = ST_MENS[S.status] || ST_MENS.isento;
    const pagos = T.pags.filter(p => p.aluno_id === a.id).slice(0, 3);
    const det = S.status === 'isento' ? (c.valor > 0 ? 'Cobrança desligada' : 'Defina o valor para começar a cobrar')
      : S.status === 'em_dia' ? `${brl(S.valor)} · próximo vencimento ${diaMes(S.vencimento)}`
      : `${brl(S.valor)} · ${mesDe(S.competencia)} vence${S.dias < 0 ? 'u' : ''} dia ${diaMes(S.vencimento)}${S.abertos > 1 ? ` · ${S.abertos} meses em aberto` : ''}${S.status === 'pendente' ? ` · corta em ${diaMes(S.liberado_ate && S.liberado_ate >= S.hoje ? maisDias(S.liberado_ate, 1) : S.corte)}` : ''}`;
    const editando = T.editVal === a.id;
    return `<li style="display:block"><div class="linha"><span><b>${esc(a.nome)}</b><br><span class="sub">${esc(det)}</span></span><span class="pill" style="background:${st.cor}">${S.status === 'vencendo' ? `Vence em ${S.dias}d` : st.txt}</span></div>
      ${S.aviso_pago_em ? `<p class="avisoPago">Disse que pagou em ${esc(dataCurta(S.aviso_pago_em))}. Confira no banco e marque como pago.</p>` : ''}
      <div class="linha" style="justify-content:flex-start;margin-top:8px">
        ${S.status !== 'isento' ? `<button class="mini ok" data-a="pagar" data-id="${a.id}" data-c="${S.competencia}">${S.status === 'em_dia' ? 'Adiantar' : 'Recebi'} ${esc(mesDe(S.competencia))}</button>` : ''}
        ${['pendente', 'bloqueado'].includes(S.status) ? `<button class="mini" data-a="folga" data-id="${a.id}">Liberar +3 dias</button>` : ''}
        <button class="mini" data-a="editVal" data-id="${a.id}">${c.valor > 0 ? 'Mudar valor' : 'Definir valor'}</button></div>
      ${editando ? `<form class="fValor" data-id="${a.id}" style="display:grid;gap:8px;margin-top:10px"><div class="dupla">
        <div><label for="vVal">Mensalidade (R$)</label><input id="vVal" name="v" type="number" inputmode="decimal" step="0.01" min="0" value="${c.valor ?? ''}" placeholder="ex.: 150" required></div>
        <div><label for="vDesde">Cobrar a partir de</label><input id="vDesde" name="d" type="month" value="${esc(String(c.cobrar_desde || primeiraCompetencia()).slice(0, 7))}"></div></div>
        <p class="sub" style="font-size:12px">Valor 0 = não cobrar deste aluno.</p>
        <div class="linha" style="justify-content:flex-start"><button class="mini ok" type="submit">Salvar</button><button class="mini" type="button" data-a="editVal" data-id="">Cancelar</button></div></form>` : ''}
      ${pagos.length ? `<p class="sub" style="font-size:12px;margin-top:8px">Pagos: ${pagos.map(p => `${esc(mesAno(p.competencia))} <button class="linkmini" data-a="despagar" data-id="${p.id}">${T.confirmar === 'pg' + p.id ? 'confirmar desfazer' : 'desfazer'}</button>`).join(' · ')}</p>` : ''}
    </li>`;
  }).join('');
  const sel = (id, v, a, b) => `<input id="${id}" type="number" min="${a}" max="${b}" value="${esc(v)}" required>`;
  return topoTre('Mensalidades') + `<main>
    ${T.cobErro ? `<section class="card"><p class="erro2">${esc(T.cobErro)}</p></section>` : ''}
    <section class="card"><h2>${esc(mesAno(mesAtual).replace(/^./, m => m.toUpperCase()))}</h2><div class="kpis kpiDin">
      <div class="kpi"><b>${brl(recebido)}</b><span>recebido no mês</span></div>
      <div class="kpi"><b>${brl(previsto)}</b><span>previsto por mês</span></div>
      <div class="kpi"><b>${n('pendente') + n('bloqueado')}</b><span>pendente${n('bloqueado') ? ` (${n('bloqueado')} bloq.)` : ''}</span></div></div>
      ${C.ligada === false ? '<p class="avisoPago">A cobrança está desligada: ninguém vê aviso nem é bloqueado.</p>' : ''}
      ${avisos.length ? `<p class="avisoPago">${avisos.length} aluno${avisos.length > 1 ? 's disseram' : ' disse'} que já pagou. Confira abaixo.</p>` : ''}</section>
    <section class="card"><div class="linha"><h2 style="margin:0">Alunos</h2><button class="mini" data-a="recarregarMens">Atualizar</button></div>
      <p class="sub" style="margin:6px 0 8px">O aluno vê um aviso discreto ${C.dias_aviso ?? 5} dias antes do dia ${C.dia_venc ?? 25}. Se não pagar, o acesso aos treinos pausa ${C.dias_tolerancia ?? 5} dias depois do vencimento e volta assim que você tocar em "Recebi".</p>
      ${linhas ? `<ul class="hist">${linhas}</ul>` : '<p class="sub">Nenhum aluno ativo.</p>'}</section>
    <section class="card"><details${C.pix_chave ? '' : ' open'}><summary><b>Pix e regras da cobrança</b></summary>
      <form id="fCob" style="display:grid;gap:10px;margin-top:12px">
        <label class="seg"><input id="cLig" type="checkbox"${C.ligada !== false ? ' checked' : ''}> Cobrança ligada</label>
        <div class="dupla"><div><label for="cDia">Dia do vencimento</label>${sel('cDia', C.dia_venc ?? 25, 1, 28)}</div>
          <div><label for="cAviso">Avisar quantos dias antes</label>${sel('cAviso', C.dias_aviso ?? 5, 0, 20)}</div></div>
        <div class="dupla"><div><label for="cTol">Dias de tolerância até pausar</label>${sel('cTol', C.dias_tolerancia ?? 5, 0, 31)}</div>
          <div><label for="cIni">Começar a cobrar em</label><input id="cIni" type="month" value="${esc(String(C.inicio || '2027-01-01').slice(0, 7))}" required></div></div>
        <div><label for="cChave">Chave Pix</label><input id="cChave" value="${esc(C.pix_chave || '')}" placeholder="celular: +5569..., e-mail, CPF ou chave aleatória"></div>
        <div><label for="cNome">Nome do titular</label><input id="cNome" value="${esc(C.pix_nome || '')}"></div>
        <div class="dupla"><div><label for="cNomeQr">Nome no QR <small>(até 25 letras)</small></label><input id="cNomeQr" maxlength="25" value="${esc(C.pix_nome_qr || '')}"></div>
          <div><label for="cCid">Cidade</label><input id="cCid" maxlength="15" value="${esc(C.pix_cidade || '')}"></div></div>
        <p class="sub" style="font-size:12px">Chave de celular vai com +55 e DDD, sem espaços. Esses dados só aparecem para alunos logados.</p>
        <button class="btn" type="submit">Salvar</button></form></details></section>
  </main>`;
}

// ================= LOGIN =================
function vLogin() {
  const L = E.login;
  if (L.treinador) { const cr = L.abaTre === 'criar'; return `<div class="login"><form id="fTre">
    <div class="lg">${LOGO}</div><h1>Painel do treinador</h1>
    <div class="abas"><button type="button" data-a="abaTre" data-v="entrar" aria-pressed="${!cr}">Entrar</button><button type="button" data-a="abaTre" data-v="criar" aria-pressed="${cr}">Criar conta (1ª vez)</button></div>
    <div><label for="tEmail">E-mail</label><input id="tEmail" type="email" autocomplete="username" value="${esc(L.email || '')}" required></div>
    <div><label for="tSenha">${cr ? 'Crie uma senha' : 'Senha'} <small style="color:#c9d6e6">(mínimo 8 caracteres)</small></label><input id="tSenha" type="password" autocomplete="${cr ? 'new-password' : 'current-password'}" minlength="8" required></div>
    ${cr ? `<div><label for="tSenha2">Repita a senha</label><input id="tSenha2" type="password" autocomplete="new-password" minlength="8" required></div>` : ''}
    <div class="erro" role="alert">${esc(L.erro)}</div><div class="ok">${esc(L.ok)}</div>
    <button class="btn" type="submit">${cr ? 'Criar conta de treinador' : 'Entrar'}</button>
    <button class="link" type="button" data-a="loginAluno">Voltar para a área do aluno</button>
  </form></div>`; }
  const pa = L.aba === 'primeiro';
  return `<div class="login"><form id="fLogin">
    <div class="lg">${LOGO}</div>
    <h1>Área do aluno</h1>
    <p>Seus treinos da semana, com PSE e histórico.</p>
    <div class="abas"><button type="button" data-a="aba" data-v="entrar" aria-pressed="${!pa}">Entrar</button><button type="button" data-a="aba" data-v="primeiro" aria-pressed="${pa}">Primeiro acesso</button></div>
    <div><label for="lUser">Usuário</label><input id="lUser" autocomplete="username" autocapitalize="none" spellcheck="false" required placeholder="o usuário que o Treinador Cadu te passou"></div>
    ${pa ? `<div><label for="lCod">Código de convite</label><input id="lCod" autocapitalize="characters" autocomplete="off" required></div>` : ''}
    <div><label for="lPin">${pa ? 'Crie seu PIN' : 'PIN'} <small style="color:#c9d6e6">(6 números)</small></label><input id="lPin" type="password" inputmode="numeric" autocomplete="${pa ? 'new-password' : 'current-password'}" pattern="[0-9]{6}" maxlength="6" required></div>
    ${pa ? `<div><label for="lPin2">Repita o PIN</label><input id="lPin2" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{6}" maxlength="6" required></div>` : ''}
    <div class="erro" role="alert">${esc(L.erro)}</div>
    <button class="btn" type="submit">${pa ? 'Criar meu acesso' : 'Entrar'}</button>
    <p style="font-size:13px">Esqueceu o PIN? Fale com o Treinador Cadu: ${esc(CFG.CONTATO || '')}</p>
    <p class="frase">A ciência DA NATação</p>
    <button class="link" type="button" data-a="loginTre" style="justify-self:center;font-size:12px">Sou o treinador</button>
  </form></div>`;
}

async function entrarAluno(f) {
  const user = f.lUser.value.trim().toLowerCase(), pin = f.lPin.value.trim();
  if (!/^\d{6}$/.test(pin)) throw new Error('O PIN tem 6 números.');
  if (E.login.aba === 'primeiro') {
    if (pin !== f.lPin2.value.trim()) throw new Error('Os dois PINs não são iguais.');
    const cod = f.lCod.value.trim().toUpperCase();
    const email = await rpc('primeiro_acesso', { p_usuario: user, p_codigo: cod });
    const { data, error } = await sb.auth.signUp({ email, password: pinSenha(pin) });
    if (error) throw error;
    if (!data.session) throw new Error('A confirmação de e-mail está ligada no Supabase. Peça ao treinador para desligar (guia de instalação).');
    await rpc('vincular_aluno', { p_usuario: user, p_codigo: cod });
  } else {
    const email = await rpc('login_email', { p_usuario: user });
    if (!email) throw new Error('Usuário não encontrado ou ainda sem primeiro acesso.');
    const { error } = await sb.auth.signInWithPassword({ email, password: pinSenha(pin) });
    if (error) throw error;
  }
  await carregar();
}

async function entrarTreinador(f) {
  const email = f.tEmail.value.trim(), senha = f.tSenha.value;
  E.login.email = email;
  const aviso = t => Object.assign(new Error(t), { amigavel: true });
  try {
    if (E.login.abaTre === 'criar') {
      if (senha !== f.tSenha2.value) throw aviso('As duas senhas não são iguais.');
      const { data, error } = await sb.auth.signUp({ email, password: senha });
      if (error) throw error;
      if (!data.session) { E.login.ok = 'Conta criada. Confirme pelo e-mail que chegou e depois toque em Entrar.'; E.login.erro = ''; E.login.abaTre = 'entrar'; render(); return; }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
    }
  } catch (e) {
    const m = (e && e.message) || '';
    if (m.includes('Invalid login credentials')) throw aviso('E-mail ou senha incorretos. Se é a primeira vez, toque em "Criar conta (1ª vez)".');
    if (m.includes('User already registered')) throw aviso('Esse e-mail já tem conta. Toque em "Entrar".');
    if (m.includes('Email not confirmed')) throw aviso('Confirme o e-mail que o Supabase mandou e tente de novo.');
    if (/Password should|weak/i.test(m)) throw aviso('Senha fraca: use pelo menos 8 caracteres.');
    throw e;
  }
  const ok = await rpc('reivindicar_treinador');
  if (!ok) { await sb.auth.signOut(); throw aviso('Esta conta não é de treinador. A conta do treinador é a primeira criada no app.'); }
  await carregar();
}

// ================= CARREGAR =================
async function carregar() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { E.papel = null; return render(); }
  if (await rpc('is_treinador')) { E.papel = 'treinador'; await carregarTreinador(); return render(); }
  const al = await q(sb.from('alunos').select(COLS_ALUNO).limit(1));
  if (!al.length || !al[0].ativo) { await sb.auth.signOut(); E.papel = null; E.login.erro = 'Acesso desativado. Fale com o Treinador Cadu.'; return render(); }
  E.papel = 'aluno'; E.aluno = al[0];
  try { E.mens = await rpc('minha_mensalidade'); } catch (_) { E.mens = null; }
  E.semanas = await q(sb.from('semanas').select('*').order('publicada_em', { ascending: false }).limit(60));
  const regs = E.semanas.length ? await q(sb.from('registros').select('*').in('semana_id', E.semanas.map(s => s.id))) : [];
  E.regs = {}; regs.forEach(r => ((E.regs[r.semana_id] ||= {})[r.treino_idx] = r));
  E.semIdx = Math.min(E.semIdx, Math.max(0, E.semanas.length - 1));
  render();
}

// ================= ALUNO =================
const semAtual = () => E.semanas[E.semIdx];
const regsDe = sem => (sem && E.regs[sem.id]) || {};

function topoSemana() {
  const sem = semAtual(), r = regsDe(sem);
  const n = sem ? sem.treinos.length : 0, feitos = sem ? sem.treinos.filter((_, i) => r[i]).length : 0;
  return `<header class="topo">
    <div class="marca">${LOGO}<button class="sair" data-a="sair">Sair</button></div>
    <p class="ola">Olá, ${esc(E.aluno.nome)}</p>
    ${sem ? `<h1>${esc(sem.titulo)}</h1><div class="per">${esc(sem.fase || '')}${E.semIdx ? ` · <b>semana anterior</b>` : ''}</div>
    <div class="prog"><div class="barra"><i style="width:${n ? feitos / n * 100 : 0}%"></i></div><b>${feitos} de ${n} concluídos</b></div>` : '<h1>Bem-vindo!</h1>'}
  </header>`;
}

function vTermo() {
  return `<header class="topo"><div class="marca">${LOGO}</div><p class="ola">Olá, ${esc(E.aluno.nome)}</p><h1>Antes de começar</h1></header>
  <main><section class="card termo"><h2>Uso dos seus dados</h2>
    <p>Para acompanhar o seu treino, este app guarda:</p>
    <ul><li>seu nome e o usuário de acesso;</li><li>os treinos que você marca como concluídos;</li><li>a PSE (esforço percebido), a duração e os comentários que você lançar.</li></ul>
    <p>Só você e o Treinador Cadu (DANAT Assessoria) veem esses dados. Eles servem apenas para planejar e ajustar os seus treinos, não são vendidos nem passados a ninguém.</p>
    <p>Você pode pedir a qualquer momento para ver, corrigir ou apagar os seus dados, falando com o Treinador Cadu: ${esc(CFG.CONTATO || '')}.</p>
    <button class="btn" data-a="aceitar">Li e concordo</button>
    <button class="btn sec" data-a="sair">Agora não</button>
  </section></main>`;
}

function vSemana() {
  const sem = semAtual();
  if (!sem) return topoSemana() + `<main>${bannerMens()}<div class="card vazio">Seus treinos ainda não foram publicados. Assim que o Treinador Cadu publicar a semana, eles aparecem aqui.</div></main>`;
  const r = regsDe(sem);
  const cols = sem.treinos.map((t, i) => [t, i]).filter(([t]) => !t.foraDoGrafico).map(([t, i]) => { const s = sess(t);
    return `<div class="col"><span style="color:${s.cor}">${s.curto}</span><i style="height:${s.nivel * 18}%;background:${s.cor}"></i><em>T${i + 1}</em></div>`; }).join('');
  const cards = sem.treinos.map((t, i) => { const s = sess(t), g = r[i], m = metragem(t).total;
    return `<button class="treino${g ? ' feito' : ''}" data-a="abrir" data-i="${i}">
      <span class="n" style="background:${s.cor}">${i + 1}</span>
      <span class="tx"><span class="t">${esc(t.titulo || 'Treino ' + (i + 1))}</span><br><span class="f">${esc(t.foco || '')}${t.semMetragem || !m ? '' : `<br>${fmt(m)} m`}</span></span>
      <span class="st">${g ? `✓ Feito<br>PSE ${g.pse}` : 'A fazer'}</span></button>`; }).join('');
  return topoSemana() + `<main>
    ${bannerMens()}
    ${E.semIdx ? `<button class="btn sec" data-a="semana" data-v="0">Voltar para a semana atual</button>` : ''}
    ${sem.recado ? `<section class="card recado"><img src="cadu.jpg" alt="Treinador Cadu"><div><b>Recado do Treinador Cadu</b><p>${esc(sem.recado)}</p></div></section>` : ''}
    <section style="display:grid;gap:10px">${cards}</section>
    ${cols ? `<section class="card"><h2>Intensidade da semana</h2><div class="cols">${cols}</div><div class="escala"><span>verde = leve</span><span>vermelho = forte</span></div></section>` : ''}
    ${(sem.objetivos || []).length ? `<section class="card"><h2>Objetivos da semana</h2><ul style="margin:0;padding-left:20px">${sem.objetivos.map(o => `<li>${esc(o)}</li>`).join('')}</ul></section>` : ''}
  </main>`;
}

function vTreino(i) {
  const sem = semAtual(), t = sem.treinos[i], s = sess(t), g = regsDe(sem)[i], m = metragem(t);
  const blocos = (t.blocos || []).map(b => `<div class="bloco"><h3>${esc(b.nome)}${b.volume ? `<span class="vol">${esc(b.volume)}</span>` : ''}</h3>${(b.itens || []).map(it =>
    `<div class="item"><p>${esc(it.texto)}</p>${it.nota ? `<small>${esc(it.nota)}</small>` : ''}</div>`).join('')}</div>`).join('');
  return `<header class="topo">
    <button class="voltar" data-a="voltar">‹ Treinos da semana</button>
    <h1>${esc(t.titulo || 'Treino ' + (i + 1))}</h1>
    <div class="per">${esc(t.foco || '')}</div>
    <span class="tag" style="background:${s.cor}">Sessão ${s.curto.toLowerCase()}</span>
  </header>
  <main>
    ${t.objetivo ? `<p class="sub" style="font-size:15px">${esc(t.objetivo)}</p>` : ''}
    <section class="card">${blocos}</section>
    ${t.semMetragem ? '' : `<div class="metr"><span>Metragem total${m.fora.length ? `<span class="obs">Sem contar: ${esc(m.fora.join('; '))}</span>` : ''}</span><b>${fmt(m.total)} m</b></div>`}
    ${t.comentario ? `<section class="card"><h2>Comentário do treinador</h2><p class="sub" style="font-size:15px">${esc(t.comentario)}</p></section>` : ''}
    ${g ? `<div class="feitoBox"><b>✓ Treino concluído</b><span>PSE ${g.pse} · ${esc(PSE_ROT[g.pse])}${g.minutos ? ` · ${g.minutos} min · carga ${fmt(g.pse * g.minutos)}` : ''}</span>
      <span class="sub">Lançado ${esc(quando(g.atualizado_em))}</span>${g.comentario ? `<p class="coment">“${esc(g.comentario)}”</p>` : ''}</div>
      <button class="btn sec" data-a="lancar" data-i="${i}">Editar lançamento</button>`
      : `<button class="btn" data-a="lancar" data-i="${i}">Marcar como concluído</button>`}
  </main>`;
}

function vHist() {
  const sem = semAtual(), r = regsDe(sem);
  const lanc = sem ? sem.treinos.map((t, i) => [i, t, r[i]]).filter(x => x[2]) : [];
  const carga = cargaDe(r), media = lanc.length ? (lanc.reduce((s, x) => s + x[2].pse, 0) / lanc.length).toFixed(1).replace('.', ',') : '–';
  const semanas = E.semanas.map((s, k) => { const rr = regsDe(s), c = cargaDe(rr), f = Object.keys(rr).length;
    return { k, s, c, f }; });
  const maxC = Math.max(1, ...semanas.map(x => x.c));
  return topoSemana() + `<main>
    ${cardMensHist()}
    <section class="card"><h2>${E.semIdx ? 'Esta semana anterior' : 'Minha semana'}</h2><div class="kpis">
      <div class="kpi"><b>${sem ? fmt(metrSemana(sem, r)) : '–'}</b><span>metros nadados</span></div>
      <div class="kpi"><b>${media}</b><span>PSE média</span></div>
      <div class="kpi"><b>${carga ? fmt(carga) : '–'}</b><span>carga (PSE × min)</span></div></div></section>
    <section class="card"><h2>Treinos lançados</h2>${lanc.length ? `<ul class="hist">${lanc.map(([i, t, g]) =>
      `<li><span><b>${esc(t.titulo || 'Treino ' + (i + 1))}</b><br><span class="sub">${esc(t.foco || '')}</span></span><span style="text-align:right"><span class="pill" style="background:${PSE_COR(g.pse)}">${g.pse}</span><br><span class="sub">${g.minutos ? g.minutos + ' min' : ''}</span></span></li>`).join('')}</ul>`
      : '<p class="sub">Nenhum treino lançado nesta semana.</p>'}</section>
    ${semanas.length > 1 ? `<section class="card"><h2>Minhas semanas</h2><p class="sub" style="margin-bottom:10px">Carga de cada semana. Toque para abrir.</p>
      <ul class="hist">${semanas.map(x => `<li class="clicavel" data-a="semana" data-v="${x.k}" style="cursor:pointer;display:block">
        <div class="linha"><b>${esc(x.s.titulo)}</b><span class="sub">${x.f}/${x.s.treinos.length} feitos · ${x.c ? fmt(x.c) : '–'}</span></div>
        <div class="barra" style="background:var(--line);margin-top:6px"><i style="width:${x.c / maxC * 100}%"></i></div></li>`).join('')}</ul></section>` : ''}
  </main>`;
}

function vFolha() {
  const F = E.folha, sem = semAtual(), t = sem.treinos[F.i], v = F.pse, ja = regsDe(sem)[F.i];
  return `<div class="veu" data-a="fecharVeu"><form class="folha" id="fPse" role="dialog" aria-label="Lançar treino">
    <h2>${esc(t.titulo || 'Treino ' + (F.i + 1))} concluído</h2>
    <div><label>Quão pesado foi o treino? <small>(PSE)</small></label>
      <p class="sub" style="margin:-2px 0 10px;font-size:13px">Pense na sessão toda, não só na última série. Não existe certo ou errado.</p>
      <div class="pse">${Array.from({ length: 11 }, (_, k) => `<button type="button" data-a="pse" data-v="${k}" aria-pressed="${v === k}" aria-label="${k}: ${PSE_ROT[k]}" style="background:${PSE_COR(k)}">${k}</button>`).join('')}</div>
      <div class="pontas"><span>0 = repouso,<br>nenhum esforço</span><span>10 = máximo,<br>não dava para mais nada</span></div>
      <div class="rot" style="color:${v == null ? 'var(--mut)' : PSE_COR(v)}">${v == null ? 'Toque num número' : v + ' · ' + PSE_ROT[v]}</div></div>
    <div class="dupla"><div><label for="fMin">Duração <small>(min)</small></label><input id="fMin" type="number" inputmode="numeric" min="1" max="600" value="${esc(F.min)}" placeholder="ex.: 50"></div>
      <div><label for="fMet">Metragem</label><input id="fMet" value="${t.semMetragem ? '–' : fmt(metragem(t).total) + ' m'}" disabled></div></div>
    <div><label for="fCom">Comentário <small>(opcional)</small></label><textarea id="fCom" maxlength="1000" placeholder="Como se sentiu, alguma dor, o que achou difícil...">${esc(F.coment)}</textarea></div>
    <div class="erro2" role="alert">${esc(F.erro || '')}</div>
    <button class="btn" type="submit"${v == null ? ' disabled style="opacity:.5"' : ''}>Salvar</button>
    ${ja ? '<button class="btn sec" type="button" data-a="desfazer">Desmarcar treino</button>' : ''}
    <button class="btn sec" type="button" data-a="fechar">Cancelar</button>
  </form></div>`;
}

async function salvarFolha(btn) {
  const F = E.folha, sem = semAtual(), min = parseInt(F.min, 10);
  ocupado(btn, true);
  try {
    const row = { semana_id: sem.id, aluno_id: E.aluno.id, treino_idx: F.i, pse: F.pse, minutos: min > 0 ? Math.min(min, 600) : null, comentario: F.coment.trim() || null };
    const [g] = await q(sb.from('registros').upsert(row, { onConflict: 'semana_id,treino_idx' }).select());
    (E.regs[sem.id] ||= {})[F.i] = g;
    E.folha = null; render();
    toast(`Treino ${F.i + 1} salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
  } catch (e) { F.erro = msgErro(e); render(); }
}

async function desfazer() {
  const F = E.folha, sem = semAtual(), g = regsDe(sem)[F.i];
  try { await q(sb.from('registros').delete().eq('id', g.id)); delete E.regs[sem.id][F.i]; E.folha = null; render(); toast('Treino desmarcado'); }
  catch (e) { F.erro = msgErro(e); render(); }
}

// ================= TREINADOR =================
async function carregarTreinador() {
  const T = E.T;
  [T.alunos, T.semanas, T.regs] = await Promise.all([
    q(sb.from('alunos').select(COLS_ALUNO).order('nome')),
    q(sb.from('semanas').select('*').order('publicada_em', { ascending: false }).limit(1000)),
    q(sb.from('registros').select('*').order('atualizado_em', { ascending: false }).limit(5000))
  ]);
  await carregarCobranca();
}
const regsSemana = id => { const o = {}; E.T.regs.forEach(r => { if (r.semana_id === id) o[r.treino_idx] = r; }); return o; };
const semanasDo = alunoId => E.T.semanas.filter(s => s.aluno_id === alunoId);

function topoTre(sub) {
  return `<header class="topo"><div class="marca">${LOGO}<button class="sair" data-a="sair">Sair</button></div>
    <p class="ola">Painel do Treinador Cadu</p><h1>${sub}</h1></header>`;
}

function vTreSemana() {
  const T = E.T, ativos = T.alunos.filter(a => a.ativo);
  if (!ativos.length) return topoTre('Semana dos alunos') + `<main><div class="card vazio">Nenhum aluno cadastrado. Comece pela aba Alunos.</div></main>`;
  const linhas = ativos.map(a => {
    const sem = semanasDo(a.id)[0];
    if (!sem) return `<tr><td><b>${esc(a.nome)}</b><br><span class="sub">sem semana publicada</span></td><td colspan="2"></td></tr>`;
    const r = regsSemana(sem.id), n = sem.treinos.length, f = Object.keys(r).length, c = cargaDe(r);
    const pills = sem.treinos.map((_, i) => r[i] ? `<span class="pill" style="background:${PSE_COR(r[i].pse)}">${r[i].pse}</span>` : '<span class="pill" style="background:var(--line);color:var(--mut)">–</span>').join(' ');
    return `<tr class="clic" data-a="verAluno" data-id="${a.id}"><td><b>${esc(a.nome)}</b><br><span class="sub">${esc(sem.titulo)} · ${f}/${n}</span></td><td>${pills}</td><td><b>${c ? fmt(c) : '–'}</b></td></tr>`;
  }).join('');
  const ultimos = T.regs.filter(r => r.comentario).slice(0, 15).map(r => {
    const a = T.alunos.find(x => x.id === r.aluno_id), s = T.semanas.find(x => x.id === r.semana_id);
    return `<li><span><b>${esc(a?.nome)}</b> · Treino ${r.treino_idx + 1} · PSE ${r.pse}<br><span class="sub">${esc(s?.titulo || '')} · ${esc(quando(r.atualizado_em))}</span><br><span class="coment">“${esc(r.comentario)}”</span></span></li>`;
  }).join('');
  return topoTre('Semana dos alunos') + `<main>
    <section class="card"><div class="linha"><h2 style="margin:0">Semana atual de cada aluno</h2><button class="mini" data-a="recarregar">Atualizar</button></div>
      <p class="sub" style="margin:6px 0 8px">Número = PSE de cada treino (0 a 10). Carga = soma de PSE × minutos. Toque no aluno para ver o histórico.</p>
      <div class="scroll"><table><thead><tr><th>Aluno</th><th>PSE por treino</th><th>Carga</th></tr></thead><tbody>${linhas}</tbody></table></div></section>
    <section class="card"><h2>Comentários recentes</h2>${ultimos ? `<ul class="hist">${ultimos}</ul>` : '<p class="sub">Nenhum comentário ainda.</p>'}</section>
  </main>`;
}

function vTreAluno() {
  const T = E.T, a = T.alunos.find(x => x.id === T.alunoSel); if (!a) { T.alunoSel = null; return vTreSemana(); }
  const sems = semanasDo(a.id);
  const blocos = sems.map(s => {
    const r = regsSemana(s.id), c = cargaDe(r);
    const itens = s.treinos.map((t, i) => { const g = r[i];
      return `<li><span><b>${esc(t.titulo || 'Treino ' + (i + 1))}</b> · ${esc(sess(t).curto)}<br><span class="sub">${esc(t.foco || '')}${t.semMetragem ? '' : ' · ' + fmt(metragem(t).total) + ' m'}</span>${g?.comentario ? `<br><span class="coment">“${esc(g.comentario)}”</span>` : ''}</span>
        <span style="text-align:right">${g ? `<span class="pill" style="background:${PSE_COR(g.pse)}">${g.pse}</span><br><span class="sub">${g.minutos ? g.minutos + ' min' : ''}</span>` : '<span class="sub">não feito</span>'}</span></li>`; }).join('');
    const conf = T.confirmar === s.id;
    return `<div class="semanaAluno"><div class="linha"><span><b>${esc(s.titulo)}</b><br><span class="sub">Publicada em ${dataCurta(s.publicada_em)} · carga ${c ? fmt(c) : '–'}</span></span>
      <button class="mini perigo" data-a="apagarSemana" data-id="${s.id}">${conf ? 'Toque de novo para apagar' : 'Apagar'}</button></div><ul class="hist">${itens}</ul></div>`;
  }).join('');
  return `<header class="topo"><button class="voltar" data-a="voltarTre">‹ Semana dos alunos</button><h1>${esc(a.nome)}</h1><div class="per">usuário ${esc(a.usuario)}</div></header>
  <main><section class="card">${blocos || '<p class="sub">Nenhuma semana publicada para este aluno.</p>'}</section></main>`;
}

function vTrePublicar() {
  const T = E.T, ativos = T.alunos.filter(a => a.ativo);
  const prevs = T.pub.map((p, k) => p.erro ? `<div class="prev"><b>${esc(p.arquivo)}</b><span class="erro2">${esc(p.erro)}</span></div>` :
    `<div class="prev"><div class="linha"><b>${esc(p.arquivo)}</b><span class="sub">${p.dados.treinos.length} treinos · ${fmt(p.dados.treinos.reduce((s, t) => s + (t.semMetragem ? 0 : metragem(t).total), 0))} m</span></div>
      <span>${esc(p.dados.titulo)}${p.dados.periodo ? ' · ' + esc(p.dados.periodo) : ''}</span>
      <div><label for="pa${k}">Aluno</label><select id="pa${k}" data-k="${k}" class="selAluno"><option value="">Escolha o aluno…</option>${ativos.map(a => `<option value="${a.id}"${a.id === p.aluno ? ' selected' : ''}>${esc(a.nome)}</option>`).join('')}</select></div>
      ${p.nomeJson ? `<span class="sub">No arquivo: ${esc(p.nomeJson)}</span>` : ''}</div>`).join('');
  const prontos = T.pub.filter(p => !p.erro && p.aluno).length;
  return topoTre('Publicar treinos') + `<main>
    <section class="card"><h2>Semana nova</h2>
      <p class="sub" style="margin-bottom:12px">Escolha os mesmos arquivos .json que geram o PDF (pasta semanas/). Pode escolher vários de uma vez, um por aluno. O aluno é reconhecido pelo nome dentro do arquivo.</p>
      <label class="btn sec" for="arqs" style="display:grid;place-items:center">Escolher arquivos .json</label>
      <input id="arqs" type="file" accept=".json,application/json" multiple hidden>
    </section>
    ${T.pub.length ? `<section class="card" style="display:grid;gap:10px"><h2>Conferir antes de publicar</h2>${prevs}
      <button class="btn" data-a="publicar"${prontos ? '' : ' disabled style="opacity:.5"'}>Publicar ${prontos} semana${prontos === 1 ? '' : 's'}</button>
      <button class="btn sec" data-a="limparPub">Limpar</button></section>` : ''}
  </main>`;
}

function lerSemanaJson(txt) {
  const d = JSON.parse(txt);
  if (!Array.isArray(d.treinos) || !d.treinos.length) throw new Error('O arquivo não tem a lista "treinos".');
  d.treinos.forEach((t, i) => { if (!Array.isArray(t.blocos)) throw new Error(`Treino ${i + 1} sem "blocos".`); });
  // Só o que o app usa: nada de dados do treinador, foto ou encerramento.
  const treinos = d.treinos.map(t => {
    const o = { sessao: t.sessao, foco: t.foco, objetivo: t.objetivo, blocos: t.blocos.map(b => ({ nome: b.nome, volume: b.volume, itens: (b.itens || []).map(it => ({ texto: it.texto, nota: it.nota, metros: it.metros })) })) };
    for (const k of ['titulo', 'comentario', 'semMetragem', 'foraDoGrafico']) if (t[k] != null) o[k] = t[k];
    return JSON.parse(JSON.stringify(o));
  });
  return { nomeJson: d.atleta?.nome || '', dados: { titulo: d.semana?.titulo || 'Treinos da semana', periodo: d.semana?.periodo || null, fase: d.semana?.fase || null, recado: d.recado || null, objetivos: d.objetivos || [], treinos } };
}
function acharAluno(nome) {
  const n = semAcento(nome); if (!n) return null;
  const ativos = E.T.alunos.filter(a => a.ativo);
  return (ativos.find(a => semAcento(a.nome) === n) || ativos.find(a => semAcento(a.nome).split(' ')[0] === n.split(' ')[0]) || {}).id || null;
}
async function escolherArquivos(files) {
  for (const f of files) {
    try { const r = lerSemanaJson(await f.text()); E.T.pub.push({ arquivo: f.name, ...r, aluno: acharAluno(r.nomeJson) }); }
    catch (e) { E.T.pub.push({ arquivo: f.name, erro: 'Arquivo inválido: ' + e.message }); }
  }
  render();
}
async function publicar(btn) {
  const T = E.T, prontos = T.pub.filter(p => !p.erro && p.aluno);
  ocupado(btn, true);
  try {
    await q(sb.from('semanas').insert(prontos.map(p => ({ aluno_id: p.aluno, ...p.dados }))));
    T.pub = T.pub.filter(p => p.erro || !p.aluno);
    await carregarTreinador(); render(); toast(`${prontos.length} semana${prontos.length === 1 ? '' : 's'} publicada${prontos.length === 1 ? '' : 's'}`);
  } catch (e) { ocupado(btn, false); toast(msgErro(e), '#d62828'); }
}

function vTreAlunos() {
  const T = E.T;
  const st = a => !a.ativo ? 'Desativado' : !a.user_id ? 'Aguardando primeiro acesso' : a.consentimento_em ? 'Ativo · termo aceito em ' + dataCurta(a.consentimento_em) : 'Ativo · termo pendente';
  const lista = T.alunos.map(a => { const conf = T.confirmar === 'pin' + a.id;
    return `<li style="display:block"><div class="linha"><span><b>${esc(a.nome)}</b><br><span class="sub">usuário <b>${esc(a.usuario)}</b> · ${esc(st(a))}${!a.user_id && a.ativo ? ` · código <b>${esc(a.codigo)}</b>` : ''}</span></span></div>
    <div class="linha" style="justify-content:flex-start;margin-top:8px">${a.user_id ? `<button class="mini" data-a="novoPin" data-id="${a.id}">${conf ? 'Toque de novo para confirmar' : 'Liberar novo PIN'}</button>` : ''}
    ${!a.user_id && a.ativo ? `<button class="mini" data-a="convite" data-id="${a.id}">Copiar convite</button><button class="mini" data-a="novoCodigo" data-id="${a.id}">${T.confirmar === 'cod' + a.id ? 'Toque de novo para confirmar' : 'Novo código'}</button>` : ''}
    <button class="mini${a.ativo ? ' perigo' : ''}" data-a="ativo" data-id="${a.id}">${a.ativo ? 'Desativar' : 'Reativar'}</button></div></li>`; }).join('');
  return topoTre('Alunos') + `<main>
    <section class="card"><h2>Como convidar</h2><p class="sub">Cada aluno tem o próprio código de convite. Cadastre o aluno, toque em "Copiar convite" e cole no WhatsApp dele. O código serve uma vez só: depois do primeiro acesso ele some.</p></section>
    <section class="card"><h2>Novo aluno</h2><form id="fAluno" style="display:grid;gap:10px">
      <div><label for="nNome">Nome</label><input id="nNome" required placeholder="ex.: Diego"></div>
      <div><label for="nUser">Usuário <small>(minúsculas, sem espaço)</small></label><input id="nUser" required pattern="[a-z0-9]{3,20}" autocapitalize="none" spellcheck="false" placeholder="ex.: diego"></div>
      <button class="btn" type="submit">Cadastrar</button></form></section>
    <section class="card"><h2>Alunos cadastrados</h2>${lista ? `<ul class="hist">${lista}</ul>` : '<p class="sub">Nenhum aluno ainda.</p>'}</section>
  </main>`;
}

function textoConvite(a) {
  return `Olá, ${a.nome}! Seus treinos agora também estão no app da DANAT Assessoria.\n\n1. Abra ${location.origin}${location.pathname}\n2. Toque em "Primeiro acesso"\n3. Usuário: ${a.usuario}\n4. Código de convite: ${a.codigo}\n5. Crie um PIN de 6 números\n\nDica: no celular, use "Adicionar à tela inicial" para virar um ícone.\nTreinador Cadu`;
}

// ================= NAVEGAÇÃO E RENDER =================
function navAluno() {
  const b = (id, ic, txt) => `<button data-a="ir" data-t="${id}"${(E.tela === id || (id === 'semana' && E.tela === 'treino')) ? ' aria-current="page"' : ''}>${ICON[ic]}${txt}</button>`;
  return `<nav><div style="grid-template-columns:1fr 1fr">${b('semana', 'treinos', 'Meus treinos')}${b('hist', 'hist', 'Minha semana')}</div></nav>`;
}
function navTre() {
  const b = (id, ic, txt) => `<button data-a="irT" data-t="${id}"${E.T.aba === id ? ' aria-current="page"' : ''}>${ICON[ic]}${txt}</button>`;
  return `<nav><div style="grid-template-columns:repeat(4,1fr)">${b('semana', 'hist', 'Semana')}${b('publicar', 'pub', 'Publicar')}${b('alunos', 'alunos', 'Alunos')}${b('mens', 'mens', 'Mensalidades')}</div></nav>`;
}

function render() {
  if (!configurado) { raiz.innerHTML = `<div class="login"><div class="card" style="color:var(--ink)"><h2>Falta configurar</h2><p class="sub">Preencha o arquivo config.js com o endereço e a chave do Supabase (ver GUIA-INSTALACAO.md).</p></div></div>`; return; }
  if (!E.papel) { raiz.innerHTML = vLogin(); return; }
  if (E.papel === 'treinador') {
    const T = E.T, corpo = T.alunoSel ? vTreAluno() : T.aba === 'publicar' ? vTrePublicar() : T.aba === 'alunos' ? vTreAlunos() : T.aba === 'mens' ? vTreMens() : vTreSemana();
    raiz.innerHTML = `<div class="app">${corpo}</div>${navTre()}`; return;
  }
  if (E.mens && E.mens.status === 'bloqueado') { raiz.innerHTML = `<div class="app" style="padding-bottom:24px">${vBloqueado()}</div>`; return; }
  if (!E.aluno.consentimento_em) { raiz.innerHTML = `<div class="app" style="padding-bottom:24px">${vTermo()}</div>`; return; }
  const corpo = E.tela === 'treino' && semAtual() ? vTreino(E.aberto) : E.tela === 'hist' ? vHist() : vSemana();
  raiz.innerHTML = `<div class="app">${corpo}</div>${navAluno()}${E.folha ? vFolha() : ''}${E.pix && E.mens ? vPixFolha() : ''}`;
}

function lerFolha() { const m = document.getElementById('fMin'), c = document.getElementById('fCom'); if (m) E.folha.min = m.value; if (c) E.folha.coment = c.value; }

raiz.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, T = E.T;
  if ((a === 'fecharVeu' || a === 'fecharPix') && el.classList.contains('veu') && e.target !== el) return;
  try {
    switch (a) {
      case 'aba': E.login.aba = el.dataset.v; E.login.erro = ''; break;
      case 'loginTre': E.login.treinador = true; E.login.erro = ''; break;
      case 'abaTre': E.login.abaTre = el.dataset.v; E.login.erro = ''; E.login.ok = ''; break;
      case 'loginAluno': E.login.treinador = false; E.login.erro = ''; E.login.ok = ''; break;
      case 'sair': await sb.auth.signOut(); E.login = { aba: 'entrar', treinador: false, erro: '', ok: '' }; Object.assign(E, { papel: null, aluno: null, semanas: [], regs: {}, tela: 'semana', folha: null, semIdx: 0, mens: null, pix: false }); E.T.alunoSel = null; break;
      case 'aceitar': await rpc('aceitar_termo'); E.aluno.consentimento_em = new Date().toISOString(); break;
      case 'abrir': E.tela = 'treino'; E.aberto = +el.dataset.i; scrollTo(0, 0); break;
      case 'voltar': E.tela = 'semana'; break;
      case 'ir': E.tela = el.dataset.t; scrollTo(0, 0); break;
      case 'semana': E.semIdx = +el.dataset.v; E.tela = 'semana'; scrollTo(0, 0); break;
      case 'lancar': { const i = +el.dataset.i, g = regsDe(semAtual())[i] || {}; E.folha = { i, pse: g.pse ?? null, min: g.minutos ?? '', coment: g.comentario ?? '' }; break; }
      case 'pse': lerFolha(); E.folha.pse = +el.dataset.v; break;
      case 'fechar': case 'fecharVeu': E.folha = null; break;
      case 'desfazer': return desfazer();
      case 'abrirPix': E.pix = true; break;
      case 'fecharPix': E.pix = false; break;
      case 'copiarPix':
        try { await navigator.clipboard.writeText(pixCodigo(E.mens)); toast('Código Pix copiado: cole no app do banco'); }
        catch (_) { toast('Não deu para copiar neste aparelho', '#d62828'); }
        return;
      case 'jaPaguei': // o link abre o WhatsApp; aqui só registra o aviso para o treinador
        rpc('avisar_pagamento').then(() => { if (E.mens) E.mens.aviso_pago_em = new Date().toISOString(); render(); }).catch(() => {});
        return;
      case 'recarregarMens': await carregarCobranca(); toast('Atualizado'); break;
      case 'editVal': T.editVal = el.dataset.id || null; break;
      case 'pagar': { const c = T.cob[el.dataset.id] || {};
        await q(sb.from('pagamentos').insert({ aluno_id: el.dataset.id, competencia: el.dataset.c, valor: c.valor ?? null }));
        await q(sb.from('cobranca_alunos').update({ aviso_pago_em: null, liberado_ate: null }).eq('aluno_id', el.dataset.id));
        await carregarCobranca(); toast(`Pagamento de ${mesDe(el.dataset.c)} registrado`); break; }
      case 'despagar':
        if (T.confirmar !== 'pg' + el.dataset.id) { T.confirmar = 'pg' + el.dataset.id; break; }
        await q(sb.from('pagamentos').delete().eq('id', el.dataset.id)); T.confirmar = null; await carregarCobranca(); toast('Pagamento desfeito'); break;
      case 'folga':
        await q(sb.from('cobranca_alunos').update({ liberado_ate: maisDias(hojePV(), 3) }).eq('aluno_id', el.dataset.id));
        await carregarCobranca(); toast('Acesso liberado por mais 3 dias'); break;
      // treinador
      case 'irT': T.aba = el.dataset.t; T.alunoSel = null; T.confirmar = null; scrollTo(0, 0); break;
      case 'recarregar': await carregarTreinador(); toast('Atualizado'); break;
      case 'verAluno': T.alunoSel = el.dataset.id; T.confirmar = null; scrollTo(0, 0); break;
      case 'voltarTre': T.alunoSel = null; break;
      case 'apagarSemana':
        if (T.confirmar !== el.dataset.id) { T.confirmar = el.dataset.id; break; }
        await q(sb.from('semanas').delete().eq('id', el.dataset.id)); T.confirmar = null; await carregarTreinador(); toast('Semana apagada'); break;
      case 'publicar': return publicar(el);
      case 'limparPub': T.pub = []; break;
      case 'novoCodigo':
        if (T.confirmar !== 'cod' + el.dataset.id) { T.confirmar = 'cod' + el.dataset.id; break; }
        await rpc('novo_codigo_aluno', { p_aluno: el.dataset.id }); T.confirmar = null; await carregarTreinador(); toast('Código novo gerado: mande o convite de novo'); break;
      case 'novoPin':
        if (T.confirmar !== 'pin' + el.dataset.id) { T.confirmar = 'pin' + el.dataset.id; break; }
        await rpc('liberar_novo_acesso', { p_aluno: el.dataset.id }); T.confirmar = null; await carregarTreinador();
        toast('Liberado: o aluno faz o primeiro acesso de novo'); break;
      case 'ativo': { const al = T.alunos.find(x => x.id === el.dataset.id);
        await q(sb.from('alunos').update({ ativo: !al.ativo }).eq('id', al.id)); await carregarTreinador(); break; }
      case 'convite': { const al = T.alunos.find(x => x.id === el.dataset.id);
        try { await navigator.clipboard.writeText(textoConvite(al)); toast('Convite copiado: cole no WhatsApp do aluno'); }
        catch (_) { toast('Não deu para copiar neste aparelho', '#d62828'); }
        return; }
      default: return;
    }
  } catch (err) { toast(msgErro(err), '#d62828'); }
  render();
});

raiz.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, btn = e.submitter;
  ocupado(btn, true);
  try {
    if (f.id === 'fLogin') await entrarAluno(f);
    else if (f.id === 'fTre') await entrarTreinador(f);
    else if (f.id === 'fPse') { lerFolha(); if (E.folha.pse != null) await salvarFolha(btn); return; }
    else if (f.classList.contains('fValor')) {
      const v = parseFloat(String(f.v.value).replace(',', '.')), d = f.d.value ? f.d.value + '-01' : null;
      if (!(v >= 0)) throw new Error('Valor inválido');
      await q(sb.from('cobranca_alunos').upsert({ aluno_id: f.dataset.id, valor: v, cobrar_desde: d }, { onConflict: 'aluno_id' }));
      E.T.editVal = null; await carregarCobranca(); render(); toast(v > 0 ? `Mensalidade salva: ${brl(v)}` : 'Aluno sem cobrança'); return;
    }
    else if (f.id === 'fCob') {
      const g = id => document.getElementById(id).value.trim();
      await q(sb.from('cobranca_config').update({ ligada: document.getElementById('cLig').checked, dia_venc: +g('cDia'), dias_aviso: +g('cAviso'),
        dias_tolerancia: +g('cTol'), inicio: g('cIni') + '-01', pix_chave: g('cChave') || null, pix_nome: g('cNome') || null,
        pix_nome_qr: pixTxt(g('cNomeQr'), 25) || null, pix_cidade: pixTxt(g('cCid'), 15) || null }).eq('id', 1));
      await carregarCobranca(); render(); toast('Cobrança salva'); return;
    }
    else if (f.id === 'fAluno') {
      const nome = f.nNome.value.trim(), usuario = f.nUser.value.trim().toLowerCase();
      await q(sb.from('alunos').insert({ nome, usuario }));
      await carregarTreinador(); render(); toast(`${nome} cadastrado`); return;
    }
  } catch (err) {
    if (E.papel) { toast(msgErro(err), '#d62828'); ocupado(btn, false); return; }
    E.login.erro = msgErro(err); E.login.ok = ''; render();
    if (/duplicate key/.test(err?.message || '')) toast('Esse usuário já existe', '#d62828');
  }
});

raiz.addEventListener('input', e => {
  if (E.folha && (e.target.id === 'fMin' || e.target.id === 'fCom')) lerFolha();
  if (e.target.id === 'nNome') { const u = document.getElementById('nUser'); if (u && !u.dataset.mexeu) u.value = semAcento(e.target.value).split(' ')[0].replace(/[^a-z0-9]/g, '').slice(0, 20); }
  if (e.target.id === 'nUser') e.target.dataset.mexeu = '1';
});
raiz.addEventListener('change', e => {
  if (e.target.id === 'arqs') { escolherArquivos([...e.target.files]); e.target.value = ''; }
  if (e.target.classList.contains('selAluno')) { E.T.pub[+e.target.dataset.k].aluno = e.target.value || null; render(); }
});

// ---------- Início ----------
if (!configurado) render();
else carregar().catch(err => { E.papel = null; E.login.erro = msgErro(err); render(); });
})();

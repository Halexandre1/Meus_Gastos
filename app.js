/* HAlexandre · Meus Gastos
   Este arquivo é público: aqui não há senha, chave nem gasto nenhum.
   O endereço, a senha e os gastos ficam só no aparelho, criptografados: sem o seu código ou o Face ID, ninguém lê. */
'use strict';
const $ = (id) => document.getElementById(id);
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const PESSOAS = ['Todos', 'Eu', 'Pai', 'Mocinha'];
const URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;

/* ---------- Guardado no aparelho ---------- */
// O que é particular vive na memória, com o app aberto, e no aparelho só dentro do cofre (criptografado).
const PARTICULAR = /^(cfg|listas|volta|ultimo|inst|mes$|dados\.)/;
let segredos = {};
const disco = {
  ler(k) { try { return JSON.parse(localStorage.getItem('mg.' + k)); } catch (e) { return null; } },
  por(k, v) { try { localStorage.setItem('mg.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  chaves() { try { return Object.keys(localStorage).filter((k) => k.startsWith('mg.')).map((k) => k.slice(3)); } catch (e) { return []; } },
  tirar(k) { try { localStorage.removeItem('mg.' + k); } catch (e) { /* nada */ } }
};
const guarda = {
  ler(k) { return PARTICULAR.test(k) ? (segredos[k] === undefined ? null : segredos[k]) : disco.ler(k); },
  por(k, v) { if (PARTICULAR.test(k)) { segredos[k] = v; salvarCofre(); } else disco.por(k, v); },
  limpar(prefixo) {
    const antes = Object.keys(segredos).filter((k) => k.startsWith(prefixo));
    antes.forEach((k) => { delete segredos[k]; });
    if (!prefixo) dek = null; // apagar tudo: nada mais pode ser gravado
    else if (antes.length) salvarCofre();
    disco.chaves().filter((k) => k.startsWith(prefixo)).forEach(disco.tirar);
  }
};
let dek = null; // chave do cofre: só na memória, enquanto o app está destravado
let filaCofre = Promise.resolve();
function salvarCofre() {
  filaCofre = filaCofre.then(async () => {
    const chave = dek;
    if (!chave) return;
    const feito = await cifrar(await chaveAES(chave), new TextEncoder().encode(JSON.stringify(segredos)));
    if (dek === chave && !disco.por('cofre', feito)) { // sem espaço: guarda só o essencial
      Object.keys(segredos).filter((k) => k.startsWith('dados.')).forEach((k) => { delete segredos[k]; });
      disco.por('cofre', await cifrar(await chaveAES(chave), new TextEncoder().encode(JSON.stringify(segredos))));
    }
  }).catch(() => {});
}

let cfg = guarda.ler('cfg');
let exemplo = false;
let dados = null;
let mesAtual = guarda.ler('mes') || '';
let quem = 'Todos';
let listas = guarda.ler('listas');
let vista = 'resumo';   // o que a tela do mês mostra: resumo ou lista
let editando = null;    // lançamento aberto para correção

/* ---------- Formatos ---------- */
const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const real = (v) => fmt.format(Math.round((v || 0) * 100) / 100 || 0);
// Olhinho: esconde os números da tela do mês. Mensagens e formulários continuam com o valor de verdade.
let oculto = guarda.ler('oculto') === true;
const ver = (v) => (oculto ? 'R$ ••••' : real(v));
const p2 = (n) => String(n).padStart(2, '0');
const br = (iso) => iso ? iso.slice(8) + '/' + iso.slice(5, 7) : '';
const nomeMes = (m) => MESES[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
const hojeISO = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
function somaMes(m, k) { const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + k; return Math.floor(t / 12) + '-' + p2(t % 12 + 1); }
function diaNoMes(m, dia) { return m + '-' + p2(Math.min(dia, new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate())); }
function el(tag, props, ...filhos) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  filhos.flat().forEach((f) => { if (f != null && f !== '') e.append(f); });
  return e;
}
function mostrarErro(id, t) { $(id).textContent = t || ''; $(id).hidden = !t; }

/* ---------- Conversa com a planilha ---------- */
async function pedir(corpo, conexao) {
  if (exemplo) return apiExemplo(corpo);
  const c = conexao || cfg;
  let resp;
  try {
    // text/plain evita a consulta prévia (OPTIONS), que o Apps Script não responde
    resp = await fetch(c.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ senha: c.senha }, corpo)), signal: AbortSignal.timeout(75000)
    });
  } catch (e) {
    const erro = new Error(navigator.onLine === false ? 'Sem internet.' : 'A planilha não respondeu.' + (conexao ? ' Confira a internet e se a implantação está como "Qualquer pessoa".' : ' Confira a internet.'));
    erro.semResposta = true;
    throw erro;
  }
  let j;
  try { j = JSON.parse(await resp.text()); } catch (e) {
    const erro = new Error('O Google devolveu uma página no lugar dos dados. Confira se a implantação é "App da Web", com acesso "Qualquer pessoa".');
    erro.semResposta = true;
    throw erro;
  }
  if (j.erro === 'Pedido desconhecido.') j.erro = 'Essa função precisa do App.gs novo. Atualize o arquivo no Apps Script e publique uma nova versão.';
  if (!j.ok) throw Object.assign(new Error(j.erro || 'Não deu certo.'), j);
  return j;
}

/* ---------- Telas ---------- */
function abrir(t) {
  if (editando && t !== 'editar') fimEdicao();
  const tela = t === 'lista' ? 'resumo' : t === 'editar' ? 'lancar' : t;
  ['conectar', 'resumo', 'lancar'].forEach((n) => { $('t-' + n).hidden = n !== tela; });
  if (tela === 'resumo') { vista = t; $('r-busca').hidden = t !== 'lista'; desenhar(); }
  $('abas').hidden = t === 'conectar';
  document.querySelectorAll('#abas button').forEach((b) => {
    if (b.dataset.t === (t === 'editar' ? 'lista' : t)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
document.querySelectorAll('#abas button').forEach((b) => { b.onclick = () => abrir(b.dataset.t); });

function ligarSeg(id, aoMudar) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) { porSeg(id, b.dataset.v); if (aoMudar) aoMudar(b.dataset.v); }
  });
}
function porSeg(id, v) { $(id).querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); }
function seg(id) { return $(id).querySelector('[aria-pressed=true]').dataset.v; }

let relogioAviso;
function avisar(texto, desfazer, fixo) {
  clearTimeout(relogioAviso);
  $('aviso').firstElementChild.textContent = texto;
  const b = $('aviso').lastElementChild;
  b.hidden = !desfazer;
  b.onclick = desfazer || null;
  $('aviso').hidden = false;
  if (!fixo) relogioAviso = setTimeout(() => { $('aviso').hidden = true; }, desfazer ? 20000 : 5000);
}

/* ---------- Conectar ---------- */
$('f-conectar').onsubmit = async (e) => {
  e.preventDefault();
  const nova = { url: $('c-url').value.trim(), senha: $('c-senha').value.trim() };
  if (!URL_OK.test(nova.url)) return mostrarErro('c-erro', 'O endereço começa com https://script.google.com e termina em /exec.');
  if (!nova.senha) return mostrarErro('c-erro', 'Digite a senha.');
  mostrarErro('c-erro');
  $('c-ir').disabled = true; $('c-ir').textContent = 'Conectando…';
  try {
    const r = await pedir({ acao: 'mes' }, nova);
    cfg = nova; guarda.por('cfg', cfg);
    $('c-senha').value = '';
    receber(r); abrir('resumo'); criarCodigo();
  } catch (err) { mostrarErro('c-erro', err.message); }
  $('c-ir').disabled = false; $('c-ir').textContent = 'Conectar';
};
$('c-exemplo').onclick = () => { exemplo = true; mesAtual = ''; $('r-exemplo').hidden = false; ['r-tempo-c', 'r-sair', 'r-trancar', 'r-codigo', 'r-rosto'].forEach((i) => { $(i).hidden = true; }); abrir('resumo'); carregar(); };
$('r-sair-exemplo').onclick = () => location.reload();
$('r-sair').onclick = () => {
  if (!confirm('Apagar deste aparelho o endereço, a senha e os dados guardados? A planilha não muda.')) return;
  guarda.limpar(''); location.reload();
};

/* ---------- Resumo ---------- */
let vez = 0;
// calado: mantém na tela o que já está lá até a resposta chegar
async function carregar(calado) {
  const minha = ++vez;
  const guardado = !exemplo && mesAtual ? guarda.ler('dados.' + mesAtual) : null;
  if (guardado) { dados = guardado.d; desenhar(); } else if (mesAtual && calado !== true) { dados = null; desenhar(); }
  estado(guardado ? 'Atualizando…' : 'Buscando na planilha…');
  try {
    const r = await pedir({ acao: 'mes', mes: mesAtual });
    if (minha === vez) { receber(r); return ''; }
  } catch (err) {
    if (minha !== vez) return;
    if (err.senha) { $('c-url').value = cfg.url; mostrarErro('c-erro', 'A senha mudou. Digite a nova.'); abrir('conectar'); return; }
    estado(err.message + (guardado ? ' Mostrando o que foi buscado em ' + guardado.em + '.' : ''), true);
    return err.message;
  }
}
function receber(r) {
  if (!exemplo && !cfg) return; // o app foi bloqueado enquanto a resposta vinha
  dados = r; mesAtual = r.mes; listas = r.listas;
  if (!exemplo) {
    const d = new Date();
    guarda.por('mes', mesAtual); guarda.por('listas', listas);
    guarda.por('dados.' + mesAtual, { d: r, em: p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + ' às ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) });
  }
  estado('');
  if (!editando) montarListas(); // no meio de uma correção, não mexe nos campos
  desenhar();
}
function estado(t, ruim) { $('r-estado').textContent = t; $('r-estado').classList.toggle('ruim', !!ruim); }

function contas(d, q) {
  const itens = d.itens.filter((x) => q === 'Todos' || x.quem === q);
  const r = { gasto: 0, gastoEu: 0, receitas: 0, falta: 0, contas: 0, qtd: 0, cats: {}, bancos: {}, entradas: [] };
  itens.forEach((x) => {
    if (x.renda) r.receitas += x.valor;
    if (x.entrada) { r.entradas.push(x); return; }
    const v = -x.valor;
    r.qtd++; r.gasto += v;
    if (x.quem === 'Eu') r.gastoEu += v;
    const c = r.cats[x.cat || 'Sem categoria'] || (r.cats[x.cat || 'Sem categoria'] = { total: 0, itens: [] });
    c.total += v; c.itens.push(x);
    if (x.cartao) {
      r.bancos[x.banco] = (r.bancos[x.banco] || 0) + v;
      if (!(d.faturas[x.banco] && d.faturas[x.banco].paga)) r.falta += v;
    } else { r.contas += v; if (x.pendente) r.falta += v; }
  });
  // igual à aba CARTÕES E FIXOS: o saldo desconta só o que é seu
  r.saldo = r.receitas - (q === 'Todos' ? r.gastoEu : r.gasto);
  r.anterior = q === 'Todos' ? d.anterior.Eu + d.anterior.Pai + d.anterior.Mocinha : d.anterior[q];
  return r;
}
function linha(nome, valor, nota, classe, classeNota) {
  return el('div', null, el('dt', null, nome, nota ? el('small', { textContent: nota, className: classeNota || '' }) : null), el('dd', { textContent: valor, className: classe || '' }));
}
function desenhar() {
  $('r-mes').textContent = mesAtual ? nomeMes(mesAtual) : 'Meus Gastos';
  porSeg('r-quem', quem);
  const corpo = $('r-corpo');
  corpo.replaceChildren();
  if (!dados) return;
  if (vista === 'lista') return desenharLista(corpo);
  const r = contas(dados, quem);
  if (!r.qtd && !r.entradas.length) { corpo.append(el('p', { className: 'vazio', textContent: 'Nenhum lançamento com vencimento neste mês.' })); return; }

  const dif = r.gasto - r.anterior;
  const mesAntes = MESES[Number(somaMes(mesAtual, -1).slice(5)) - 1].toLowerCase();
  corpo.append(el('div', { className: 'total' }, el('span', { textContent: 'Total gasto' }), el('strong', { textContent: ver(r.gasto) }),
    el('span', { textContent: !r.anterior ? r.qtd + (r.qtd === 1 ? ' lançamento' : ' lançamentos') : Math.abs(dif) < 0.005 ? 'Igual a ' + mesAntes : ver(Math.abs(dif)) + (dif > 0 ? ' a mais que em ' : ' a menos que em ') + mesAntes })));

  const devedor = DEVEDORES.includes(quem);
  if (devedor && dados.receber) blocoReceber(corpo);
  if (devedor) corpo.append(el('h2', { textContent: 'Com o banco' }));
  const l = el('dl', { className: 'linhas' }, linha(devedor ? 'Falta você pagar' : 'Falta pagar', ver(r.falta), '', r.falta > 0.004 ? 'alerta' : 'bom'));
  if (r.receitas) l.append(linha('Receitas', ver(r.receitas)), linha('Saldo', ver(r.saldo), quem === 'Todos' ? 'Receitas menos os seus gastos' : '', r.saldo < 0 ? 'ruim' : 'bom'));
  corpo.append(l);
  
  if (quem === 'Todos' && dados.receber) {
    const linhas = DEVEDORES.map((q) => [q, saldoReceber(q)]).filter(([, s]) => s.devido || s.recebido || s.antes);
    if (linhas.length) corpo.append(el('h2', { textContent: 'A receber' }), el('div', { className: 'receb' }, linhas.map(([q, s]) => {
      const linha = el('button', { type: 'button', className: 'lanc', onclick: () => { quem = q; desenhar(); window.scrollTo(0, 0); } },
        el('span', null, q, el('small', { textContent: [s.recebido ? 'Recebido ' + ver(s.recebido) + ' de ' + ver(s.devido) : '', textoAntes(s.antes)].filter(Boolean).join('. ') })),
        el('em', { textContent: s.falta > 0 ? ver(s.falta) : s.falta < 0 ? 'Sobrou ' + ver(-s.falta) : 'Recebido', className: s.falta > 0 ? 'alerta' : 'bom' }));
      // arrastar para a esquerda: registra hoje o que falta receber (para desfazer, abra a pessoa e toque no ×)
      return s.falta > 0 ? comDeslize(linha, false, (acao) => marcarRecebido(q, s, acao), 'Recebi') : linha;
    })));
  }
  if (quem !== 'Todos' && r.qtd) corpo.append(el('button', { type: 'button', className: 'bt secundario', textContent: quem === 'Eu' ? 'Enviar meu resumo' : 'Enviar resumo para ' + (quem === 'Pai' ? 'o Pai' : 'a Mocinha'), onclick: abrirEnvio }));

  const cats = Object.entries(r.cats).sort((a, b) => b[1].total - a[1].total);
  if (cats.length) {
    const maior = Math.max(cats[0][1].total, 0.01);
    corpo.append(el('h2', { textContent: 'Por categoria' }));
    cats.forEach(([nome, c]) => {
      const barra = el('i'); barra.style.setProperty('--p', (oculto ? 0 : Math.max(0, c.total / maior * 100)) + '%');
      const det = el('details', { className: 'cat' }, el('summary', null, el('b', { textContent: nome }), el('span', { textContent: ver(c.total) }), barra));
      det.addEventListener('toggle', () => { // monta a lista só quando abre
        if (det.open && det.children.length === 1) {
          det.append(...recentes(c.itens).map((x) => botaoLanc(x, false)));
        }
      });
      corpo.append(det);
    });
  }

  const nomes = Object.keys(r.bancos);
  if (quem === 'Todos') Object.keys(dados.faturas).forEach((b) => { if (dados.faturas[b].real && !nomes.includes(b)) nomes.push(b); });
  if (nomes.length || r.contas) {
    corpo.append(el('h2', { textContent: 'Por cartão e conta' }));
    const lb = el(quem === 'Todos' ? 'div' : 'dl', { className: quem === 'Todos' ? 'faturas' : 'linhas' });
    nomes.sort((a, b) => (r.bancos[b] || 0) - (r.bancos[a] || 0)).forEach((b) => {
      const f = dados.faturas[b], prev = r.bancos[b] || 0;
      const notas = [];
      let atencao = false;
      if (f && f.paga) notas.push('Fatura paga');
      else if (quem === 'Todos' && estaFechada(b, dados.mes)) notas.push('Fatura fechada');
      const temReal = f && f.real !== null && (f.real || !prev);
      if (quem === 'Todos' && temReal) {
        const d = Math.round((f.real - prev) * 100) / 100;
        if (d) { atencao = true; notas.push((d > 0 ? 'Falta lançar ' : 'Lançado a mais ') + ver(Math.abs(d))); } else if (!f.paga) notas.push('Valor da fatura confere');
      }
      if (quem !== 'Todos' || !b) { lb.append(linha(b || 'Sem banco', ver(prev), notas.join('. '))); return; }
      const classe = atencao ? 'alerta' : notas.length ? '' : 'bom';
      const frenteFatura = el('button', { type: 'button', className: 'lanc', onclick: () => abrirFatura(b, prev) },
        el('span', null, (f && f.paga ? '✅ ' : '') + b, el('small', { textContent: notas.join('. ') || 'Informar a fatura', className: classe })), el('em', { textContent: ver(prev) }));
      lb.append(comDeslize(frenteFatura, !!(f && f.paga), (acao, pagar) => marcarFatura(b, prev, acao, pagar)));
    });
    if (r.contas) lb.append(quem === 'Todos' ? el('div', { className: 'lanc' }, el('span', null, 'Contas e Pix'), el('em', { textContent: ver(r.contas) })) : linha('Contas e Pix', ver(r.contas)));
    corpo.append(lb);
  }
  if (r.entradas.length) {
    corpo.append(el('h2', { textContent: 'Entradas' }), el('dl', { className: 'linhas' }, r.entradas.map((x) => linha(x.desc || x.sub, ver(x.valor), [br(x.venc), x.banco].filter(Boolean).join(', '), 'bom'))));
  }
}

/* ---------- Pago ou não pago (usado pelo filtro dos lançamentos) ---------- */
// Compra de cartão está paga quando a fatura do banco foi marcada como paga; conta, quando o status é Pago.
function estaPago(x) { return x.cartao ? !x.pendente || !!(dados.faturas[x.banco] && dados.faturas[x.banco].paga) : !x.pendente; }

/* ---------- Lista de lançamentos do mês ---------- */
const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const recentes = (l) => l.slice().sort((a, b) => b.data.localeCompare(a.data) || (b.linha || 0) - (a.linha || 0));
// Marcar pago / não pago (só contas; compra de cartão segue a fatura do banco)
async function marcarPago(x, botao, pagar) {
  if (!x.marca) return avisar('Para marcar por aqui, atualize antes o App.gs no Apps Script.');
  const m = x.desc.match(PARCELA);
  if (m && Number(m[3]) > 1) return editar(x); // parcela: abre a correção normal
  const p = { acao: 'corrigir', linha: x.linha, marca: x.marca, todas: false, item: {
    entrada: false, categoria: x.cat, subcategoria: x.sub, valor: Math.abs(x.valor), parcelas: 1, descricao: x.desc, fornecedor: x.forn || '',
    instituicao: x.banco, data: x.data, vencimento: x.venc, forma: 'Conta', responsavel: x.quem, status: pagar ? 'Pago' : 'Pendente' } };
  botao.disabled = true; botao.textContent = 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    const texto = (pagar ? 'Marcada como paga: ' : 'Voltou para não paga: ') + (x.desc || x.sub);
    if (!exemplo && r.qtd) { guarda.limpar('dados.'); guarda.limpar('ultimo'); guarda.por('volta', { id: r.volta, em: Date.now(), texto }); }
    avisar(exemplo ? 'Exemplo: nada foi alterado.' : r.qtd ? texto : 'Nada mudou.', exemplo || !r.qtd ? null : voltarAtras);
    if (r.qtd) carregar(true);
  } catch (err) {
    avisar(err.semResposta ? err.message + ' Toque de novo: o pedido não é feito duas vezes.' : err.message);
  }
  botao.disabled = false; botao.textContent = estaPago(x) ? 'Não pago' : 'Pago';
}
// Fatura do cartão: o mesmo que abrir a fatura e trocar "Paga?", sem mexer no valor informado
async function marcarFatura(banco, prev, botao, pagar) {
  const f = dados.faturas[banco] || { real: null, paga: false };
  const mes = mesAtual;
  const p = { acao: 'fatura', mes, banco, real: f.real, paga: pagar };
  // ao pagar, as compras pendentes deste cartão passam para Pago (igual à pergunta da tela da fatura); ao desmarcar, nada muda nelas
  if (pagar && dados.itens.some((x) => x.cartao && x.banco === banco && x.pendente)) p.compras = 'Pago';
  botao.disabled = true; botao.textContent = 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    if (dados && mesAtual === mes) { dados.faturas[banco] = { real: r.real, paga: r.paga }; desenhar(); }
    if (!exemplo) guarda.limpar('dados.');
    if (r.volta) guarda.por('volta', { id: r.volta, em: Date.now(), texto: 'Fatura ' + banco + ' e a situação de ' + r.qtd + (r.qtd === 1 ? ' compra' : ' compras') });
    const ok = 'Fatura ' + banco + (r.paga ? ' paga' : ' voltou para não paga');
    avisar(exemplo ? 'Exemplo: a planilha não muda.' : p.compras && r.qtd === undefined ? ok + ', mas as compras não mudaram: falta atualizar o App.gs.'
      : ok + (r.qtd ? ' e ' + r.qtd + (r.qtd === 1 ? ' compra em ' : ' compras em ') + p.compras + '.' : '.'), r.volta ? voltarAtras : null);
    if (!exemplo) carregar(true);
  } catch (err) {
    botao.disabled = false; botao.textContent = pagar ? 'Pago' : 'Não pago';
    avisar(err.semResposta ? err.message + ' Toque de novo: o pedido não é feito duas vezes.' : err.message);
  }
}
// A receber: registra de uma vez o valor que falta, com a data de hoje
async function marcarRecebido(q, s, botao) {
  const p = { acao: 'receber', mes: mesAtual, quem: q, valor: arred(s.falta), data: hojeISO() };
  botao.disabled = true; botao.textContent = 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    aplicarRecebidos(r);
    avisar(exemplo ? 'Exemplo: a planilha não muda.' : 'Recebimento ' + artigo(q) + ' de ' + real(p.valor) + ' registrado. Para desfazer, abra ' + q + ' e toque no ×.');
  } catch (err) {
    botao.disabled = false; botao.textContent = 'Recebi';
    avisar(err.semResposta ? err.message + ' Toque de novo: não registra duas vezes.' : err.message);
  }
}
// Arrastar a linha para a esquerda mostra o botão Pago / Não pago
let abertaDesliza = null;
// tocar fora de uma linha aberta fecha o botão
document.addEventListener('touchstart', (e) => { if (abertaDesliza && !e.target.closest('.desliza')) fechaDesliza(); }, { passive: true });
function fechaDesliza() { if (abertaDesliza) { abertaDesliza.style.transform = ''; abertaDesliza = null; } }
function linhaDesliza(x, comCat) {
  return comDeslize(botaoLanc(x, comCat), estaPago(x), (acao, pagar) => marcarPago(x, acao, pagar));
}
function comDeslize(frente, pago, aoMarcar, rotuloSim = 'Pago') {
  const acao = el('button', { type: 'button', className: 'acao ' + (pago ? 'nao' : 'sim'), textContent: pago ? 'Não pago' : rotuloSim });
  acao.onclick = () => { fechaDesliza(); aoMarcar(acao, !pago); };
  const caixa = el('div', { className: 'desliza' }, acao, frente);
  const LARG = 96;
  let x0 = 0, y0 = 0, dx = 0, modo = '', base = 0;
  frente.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; modo = '';
    base = abertaDesliza === frente ? -LARG : 0;
    if (abertaDesliza && abertaDesliza !== frente) fechaDesliza();
  }, { passive: true });
  frente.addEventListener('touchmove', (e) => {
    const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
    if (!modo) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; modo = Math.abs(mx) > Math.abs(my) * 1.5 ? 'h' : 'v'; }
    if (modo !== 'h') return;
    e.preventDefault();
    dx = Math.max(-LARG, Math.min(0, base + mx));
    frente.style.transition = 'none'; frente.style.transform = 'translateX(' + dx + 'px)';
  }, { passive: false });
  frente.addEventListener('touchend', () => {
    frente.style.transition = '';
    if (modo !== 'h') return;
    frente.dataset.arrastou = '1'; setTimeout(() => delete frente.dataset.arrastou, 350);
    if (dx < -LARG / 2) { frente.style.transform = 'translateX(' + -LARG + 'px)'; abertaDesliza = frente; }
    else { frente.style.transform = ''; if (abertaDesliza === frente) abertaDesliza = null; }
  });
  const abrirEdicao = frente.onclick;
  frente.onclick = (e) => { if (frente.dataset.arrastou) return; if (abertaDesliza && abertaDesliza.isConnected) return fechaDesliza(); abertaDesliza = null; abrirEdicao(e); };
  return caixa;
}
function botaoLanc(x, comCat) {
  return el('button', { type: 'button', className: 'lanc', onclick: () => editar(x) },
    el('span', null, x.desc || x.sub, comCat && x.valor < 0 && estaPago(x) ? el('i', { className: 'ok', textContent: '✓' }) : '', el('small', { textContent: [br(x.data), x.banco, comCat ? x.cat : '', quem === 'Todos' && x.quem !== 'Eu' ? x.quem : ''].filter(Boolean).join(', ') })),
    el('em', { textContent: x.valor > 0 ? '+ ' + ver(x.valor) : ver(-x.valor), className: x.valor > 0 ? 'bom' : '' }));
}
function desenharLista(corpo) {
  const v = guarda.ler('volta');
  $('b-voltar').hidden = !v || Date.now() - v.em > 6 * 3600000;
  const palavras = semAcento($('b-texto').value).split(/\s+/).filter(Boolean);
  const pg = seg('b-pago');
  const achados = recentes(dados.itens.filter((x) => {
    if (quem !== 'Todos' && x.quem !== quem) return false;
    if (pg !== 'todos' && (x.valor > 0 || estaPago(x) !== (pg === 'sim'))) return false;
    const t = semAcento([x.desc, x.forn, x.banco, x.cat, x.sub, x.quem, br(x.data), real(Math.abs(x.valor)), x.pendente ? 'pendente' : 'pago'].join(' '));
    return palavras.every((p) => t.includes(p));
  }));
  if (!achados.length) { corpo.append(el('p', { className: 'vazio', textContent: palavras.length || pg !== 'todos' ? 'Nada encontrado neste mês.' : 'Nenhum lançamento com vencimento neste mês.' })); return; }
  const gasto = achados.reduce((t, x) => t - (x.entrada ? 0 : x.valor), 0);
  corpo.append(el('p', { className: 'contagem', textContent: achados.length + (achados.length === 1 ? ' lançamento, ' : ' lançamentos, ') + ver(gasto) + ' em gastos' }));
  achados.forEach((x) => corpo.append(x.valor < 0 && !x.cartao ? linhaDesliza(x, true) : botaoLanc(x, true)));
}
$('b-texto').oninput = desenhar;
ligarSeg('b-pago', desenhar);
$('b-voltar').onclick = () => { if (confirm('Desfazer a última alteração?\n\n' + guarda.ler('volta').texto)) voltarAtras(); };

/* ---------- Corrigir e apagar ---------- */
const PARCELA = /^(.*) (\d{1,2})\/(\d{1,2})$/;
let voltaRolagem = 0;
function escolherOuCriar(sel, v) {
  // categoria ou banco que saiu das listas continua aparecendo no lançamento antigo
  if (v && !Array.from(sel.options).some((o) => o.value === v)) sel.append(new Option(v, v));
  sel.value = v;
}
function editar(x) {
  if (!x.marca) return avisar('Para corrigir por aqui, atualize antes o App.gs no Apps Script.');
  const deVolta = vista;
  voltaRolagem = window.scrollY;
  const m = x.desc.match(PARCELA), parcelado = !!m && Number(m[3]) > 1;
  preencher({ entrada: x.valor > 0, categoria: x.cat, subcategoria: x.sub, valor: Math.abs(x.valor), parcelas: 1, descricao: parcelado ? m[1] : x.desc, fornecedor: x.forn,
    instituicao: x.banco, data: x.data, vencimento: x.venc, forma: x.cartao ? 'Cartão' : 'Conta', responsavel: x.quem, status: x.pendente ? 'Pendente' : 'Pago' });
  escolherOuCriar($('f-cat'), x.cat); escolherOuCriar($('f-sub'), x.sub); escolherOuCriar($('f-inst'), x.banco);
  porModo('form'); porSeg('f-todas', 'uma'); $('f-todas-n').hidden = true;
  editando = Object.assign({ deVolta, parcelado }, x);
  modoEdicao(true);
  $('l-titulo').textContent = parcelado ? 'Corrigir parcela ' + m[2] + ' de ' + m[3] : 'Corrigir lançamento';
  $('f-todas-c').hidden = !parcelado;
  $('aviso').hidden = true; // não cobre os botões
  previa(); abrir('editar');
}
function modoEdicao(sim) {
  ['l-modo', 'f-parc-c', 'l-ultimo'].forEach((i) => { $(i).hidden = sim; });
  $('f-edicao').hidden = !sim;
  $('f-ir').textContent = sim ? 'Salvar correção' : 'Gravar';
  $('f-venc-r').textContent = sim ? 'Vencimento' : 'Vencimento, se for diferente do padrão';
  if (!sim) { $('f-todas-c').hidden = true; $('l-titulo').textContent = 'Lançar'; }
}
function fimEdicao() { editando = null; modoEdicao(false); limparForm(); }
function sairEdicao() { const v = editando.deVolta; fimEdicao(); abrir(v); window.scrollTo(0, voltaRolagem); }
ligarSeg('f-todas', (v) => { $('f-todas-n').hidden = v !== 'todas'; });
$('f-cancelar').onclick = sairEdicao;

async function alterar(corpo, botao, texto) {
  const x = editando, rotulo = botao.textContent;
  const p = Object.assign({ linha: x.linha, marca: x.marca, todas: x.parcelado && seg('f-todas') === 'todas' }, corpo);
  mostrarErro('f-erro');
  $('f-ir').disabled = $('f-apagar').disabled = $('f-cancelar').disabled = true;
  botao.textContent = corpo.acao === 'apagar' ? 'Apagando…' : 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    if (!exemplo && r.qtd) { guarda.limpar('dados.'); guarda.limpar('ultimo'); guarda.por('volta', { id: r.volta, em: Date.now(), texto: (corpo.acao === 'apagar' ? 'Apagado: ' : 'Corrigido: ') + x.desc }); }
    if (editando === x) sairEdicao();
    avisar(exemplo ? 'Exemplo: nada foi alterado.' : r.qtd ? texto(r.qtd) : 'Você não mudou nada.', exemplo || !r.qtd ? null : voltarAtras);
    if (r.qtd) carregar(true);
  } catch (err) {
    const t = err.semResposta ? err.message + ' Toque de novo: o pedido não é feito duas vezes.' : err.message;
    if (editando === x) mostrarErro('f-erro', t); else avisar(t);
  }
  botao.textContent = rotulo;
  $('f-ir').disabled = $('f-apagar').disabled = $('f-cancelar').disabled = false;
}
function salvarCorrecao() {
  let it;
  try { it = lerForm(); if (!it.vencimento) throw new Error('Escolha o vencimento.'); } catch (err) { return mostrarErro('f-erro', err.message); }
  alterar({ acao: 'corrigir', item: it }, $('f-ir'), (n) => n > 1 ? n + ' parcelas corrigidas.' : 'Lançamento corrigido.');
}
$('f-apagar').onclick = () => {
  const todas = editando.parcelado && seg('f-todas') === 'todas';
  const nome = todas ? editando.desc.match(PARCELA)[1] : editando.desc;
  if (confirm((todas ? 'Apagar da planilha TODAS as parcelas, de todos os meses?' : 'Apagar da planilha?') + '\n\n' + nome + ', ' + (todas ? 'parcelas de ' : '') + real(Math.abs(editando.valor))))
    alterar({ acao: 'apagar' }, $('f-apagar'), (n) => n > 1 ? n + ' parcelas apagadas.' : 'Lançamento apagado.');
};
async function voltarAtras() {
  const v = guarda.ler('volta');
  if (!v) return;
  avisar('Desfazendo…', null, true);
  try {
    await pedir({ acao: 'voltar', volta: v.id, id: idDo({ voltar: v.id }) });
    guarda.limpar('volta'); guarda.limpar('dados.');
    avisar('Pronto, voltou como estava.'); carregar(true);
  } catch (err) { if (err.vencido) { guarda.limpar('volta'); desenhar(); } avisar(err.message); }
}

PESSOAS.forEach((p) => $('r-quem').append(el('button', { type: 'button', textContent: p })));
$('r-quem').querySelectorAll('button').forEach((b, i) => { b.dataset.v = PESSOAS[i]; });
ligarSeg('r-quem', (v) => { quem = v; desenhar(); });
function mudarMes(k) { if (mesAtual) { mesAtual = somaMes(mesAtual, k); carregar(); } }
function marcarOlho() { $('r-olho').setAttribute('aria-pressed', String(oculto)); $('r-olho').setAttribute('aria-label', oculto ? 'Mostrar valores' : 'Esconder valores'); }
$('r-olho').onclick = () => { oculto = !oculto; guarda.por('oculto', oculto); marcarOlho(); const y = window.scrollY; desenhar(); window.scrollTo(0, y); };
marcarOlho();
$('r-ant').onclick = () => mudarMes(-1);
$('r-prox').onclick = () => mudarMes(1);
$('r-atualizar').onclick = async () => {
  const b = $('r-atualizar');
  b.disabled = true; b.textContent = 'Atualizando…';
  avisar('Atualizando…', null, true);
  const erro = await carregar();
  b.disabled = false; b.textContent = 'Atualizar';
  const d = new Date();
  // sem resposta definida = você mudou de mês ou de tela no meio do caminho
  if (erro === undefined) $('aviso').hidden = true; else avisar(erro || 'Atualizado às ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + '.');
};

/* ---------- A receber do Pai e da Mocinha ---------- */
// Controle à parte do "pago" do banco: compara o gasto de cada um com o dinheiro que já chegou.
const DEVEDORES = ['Pai', 'Mocinha'];
const arred = (v) => Math.round(v * 100) / 100;
const artigo = (q) => (q === 'Pai' ? 'do Pai' : 'da Mocinha');
const textoAntes = (v) => (v > 0 ? 'Mais ' + ver(v) + ' de meses anteriores' : v < 0 ? 'Crédito de ' + ver(-v) + ' de meses anteriores' : '');
function saldoReceber(q) {
  const { devido, recebidos } = dados.receber;
  const meus = recebidos.filter((x) => x.quem === q);
  const soma = (l) => l.reduce((t, x) => t + x.valor, 0);
  const lista = meus.filter((x) => x.mes === mesAtual);
  const dev = arred(devido[q][mesAtual] || 0), rec = arred(soma(lista));
  const devAntes = Object.keys(devido[q]).filter((m) => m < mesAtual).reduce((t, m) => t + arred(devido[q][m]), 0);
  return { devido: dev, recebido: rec, falta: arred(dev - rec), antes: arred(devAntes - soma(meus.filter((x) => x.mes < mesAtual))), lista };
}
function blocoReceber(corpo) {
  const s = saldoReceber(quem);
  if (!s.devido && !s.recebido && !s.antes) return;
  corpo.append(el('h2', { textContent: 'A receber ' + artigo(quem) }));
  const b = el('div', { className: 'receb' });
  const fila = (nome, valor, classe, nota, tirar) => el('div', { className: 'lanc' }, el('span', null, nome, nota ? el('small', { textContent: nota }) : null), el('em', { textContent: valor, className: classe || '' }), tirar || null);
  s.lista.forEach((x) => {
    const t = el('button', { type: 'button', className: 'tirar', textContent: '×', onclick: () => tirarRecebimento(x) });
    t.setAttribute('aria-label', 'Apagar recebimento de ' + ver(x.valor));
    b.append(fila('Recebido' + (x.data ? ' em ' + br(x.data) : ''), ver(x.valor), 'bom', '', t));
  });
  b.append(s.falta > 0 ? fila('Falta receber', ver(s.falta), 'alerta', textoAntes(s.antes))
    : s.falta < 0 ? fila('Recebido a mais', ver(-s.falta), 'bom', textoAntes(s.antes)) : fila('Tudo recebido', ver(s.recebido), 'bom', textoAntes(s.antes)));
  corpo.append(b);
  if (s.falta > 0) corpo.append(el('button', { type: 'button', className: 'bt principal', textContent: 'Registrar recebimento', onclick: abrirReceber }));
}
let recebendo = null;
function abrirReceber() {
  const s = saldoReceber(quem);
  recebendo = { quem, mes: mesAtual };
  $('v-titulo').textContent = 'Receber ' + artigo(quem) + ', ' + nomeMes(mesAtual).toLowerCase();
  $('v-nota').textContent = 'Falta receber ' + real(s.falta) + '. Se veio só uma parte, mude o valor.';
  $('v-valor').value = emCentavos(Math.round(s.falta * 100));
  $('v-data').value = hojeISO();
  mostrarErro('v-erro');
  $('receber').showModal(); $('v-titulo').focus();
}
$('v-valor').addEventListener('input', () => {
  const t = $('v-valor').value.replace(/\D/g, '');
  $('v-valor').value = Number(t) ? emCentavos(Math.min(Number(t), 999999999)) : '';
});
$('v-fechar').onclick = () => $('receber').close();
function aplicarRecebidos(r) {
  if (!exemplo) guarda.limpar('dados.');
  if (dados && dados.receber && r.recebidos) dados.receber.recebidos = r.recebidos;
  const y = window.scrollY; desenhar(); window.scrollTo(0, y);
  if (!exemplo) carregar(true);
}
$('v-form').onsubmit = async (e) => {
  e.preventDefault();
  const a = recebendo, c = Number($('v-valor').value.replace(/\D/g, ''));
  if (!c) return mostrarErro('v-erro', 'Digite o valor recebido.');
  if (!$('v-data').value) return mostrarErro('v-erro', 'Escolha a data.');
  const p = { acao: 'receber', mes: a.mes, quem: a.quem, valor: c / 100, data: $('v-data').value };
  mostrarErro('v-erro');
  $('v-ir').disabled = true; $('v-ir').textContent = 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    if (recebendo === a) $('receber').close();
    aplicarRecebidos(r);
    avisar(exemplo ? 'Exemplo: a planilha não muda.' : 'Recebimento de ' + real(p.valor) + ' registrado.');
  } catch (err) {
    const t = err.semResposta ? err.message + ' Toque de novo: não registra duas vezes.' : err.message;
    if (recebendo === a && $('receber').open) mostrarErro('v-erro', t); else avisar(t);
  }
  $('v-ir').disabled = false; $('v-ir').textContent = 'Marcar como recebido';
};
async function tirarRecebimento(x) {
  if (!confirm('Apagar este recebimento?\n\n' + x.quem + ', ' + real(x.valor) + (x.data ? ' em ' + br(x.data) : ''))) return;
  avisar('Apagando…', null, true);
  const p = { acao: 'apagarRecebimento', linha: x.linha, marca: x.marca };
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    aplicarRecebidos(r); avisar(exemplo ? 'Exemplo: a planilha não muda.' : 'Recebimento apagado.');
  } catch (err) { avisar(err.message); }
}

/* ---------- Fatura do cartão ---------- */
let faturaAberta = null;
const emCentavos = (c) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 }).format(c / 100);
function notaFatura() {
  const { prev } = faturaAberta, t = $('t-real').value.replace(/\D/g, '');
  const d = t ? Number(t) - Math.round(prev * 100) : 0;
  $('t-prev').textContent = 'Lançado neste cartão: ' + real(prev) + '.' + (d ? (d > 0 ? ' Falta lançar ' : ' Lançado a mais ') + real(Math.abs(d) / 100) + '.' : t ? ' Confere com a fatura.' : '');
}
// Pergunta se as compras deste cartão, no mês, acompanham a situação da fatura.
function perguntaCompras() {
  const paga = seg('t-paga') === 'sim';
  const n = faturaAberta.compras.filter((x) => x.pendente === paga).length;
  $('t-compras-c').hidden = !n || (!paga && !faturaAberta.jaPaga);
  $('t-compras-r').textContent = (n === 1 ? 'Passar também 1 compra para ' : 'Passar também as ' + n + ' compras para ') + (paga ? 'Pago?' : 'Pendente?');
  // o "Sim" só vem marcado quando você está pagando a fatura agora
  porSeg('t-compras', paga && !faturaAberta.jaPaga ? 'sim' : 'nao');
}
function abrirFatura(banco, prev) {
  const f = dados.faturas[banco] || { real: null, paga: false };
  faturaAberta = { banco, prev, mes: mesAtual, jaPaga: f.paga, compras: dados.itens.filter((x) => x.cartao && x.banco === banco) };
  $('t-titulo').textContent = 'Fatura ' + banco + ', ' + nomeMes(mesAtual).toLowerCase();
  $('t-real').value = f.real !== null && (f.real || !prev) ? emCentavos(Math.round(f.real * 100)) : '';
  $('t-usar').hidden = prev <= 0;
  porSeg('t-paga', f.paga ? 'sim' : 'nao');
  faturaAberta.fechadaAntes = estaFechada(banco, mesAtual);
  porSeg('t-fechada', faturaAberta.fechadaAntes ? 'sim' : 'nao');
  notaAberta();
  mostrarErro('t-erro'); notaFatura(); perguntaCompras();
  $('fatura').showModal(); $('t-titulo').focus();
}
const estaFechada = (banco, mes) => !!(listas && listas.fechadas && listas.fechadas[banco] && listas.fechadas[banco][mes]);
// Mostra em qual vencimento cai a próxima compra deste cartão, já considerando a marca que está na tela.
function notaAberta() {
  const a = faturaAberta, antes = listas.fechadas || (listas.fechadas = {}), guardado = antes[a.banco];
  const copia = Object.assign({}, guardado || {});
  if (seg('t-fechada') === 'sim') copia[a.mes] = true; else delete copia[a.mes];
  antes[a.banco] = copia;
  const v = faturaAberta_(a.banco, hojeISO());
  if (guardado) antes[a.banco] = guardado; else delete antes[a.banco];
  $('t-aberta').textContent = v ? 'Próximas compras neste cartão: vencimento ' + br(v) + '/' + v.slice(0, 4) + '.' : '';
}
ligarSeg('t-fechada', notaAberta);
$('t-real').addEventListener('input', () => {
  const t = $('t-real').value.replace(/\D/g, '');
  $('t-real').value = t ? emCentavos(Math.min(Number(t), 999999999)) : '';
  notaFatura();
});
$('t-usar').onclick = () => { $('t-real').value = emCentavos(Math.round(faturaAberta.prev * 100)); notaFatura(); };
ligarSeg('t-paga', perguntaCompras);
ligarSeg('t-compras');
$('t-fechar').onclick = () => $('fatura').close();
$('t-form').onsubmit = async (e) => {
  e.preventDefault();
  const a = faturaAberta, t = $('t-real').value.replace(/\D/g, '');
  const p = { acao: 'fatura', mes: a.mes, banco: a.banco, real: t ? Number(t) / 100 : null, paga: seg('t-paga') === 'sim' };
  if (!$('t-compras-c').hidden && seg('t-compras') === 'sim') p.compras = p.paga ? 'Pago' : 'Pendente';
  const fechar = seg('t-fechada') === 'sim';
  if (fechar !== a.fechadaAntes) p.fechada = fechar;
  mostrarErro('t-erro');
  $('t-ir').disabled = true; $('t-ir').textContent = 'Salvando…';
  try {
    const r = await pedir(Object.assign({ id: idDo(p) }, p));
    pedido = { corpo: '', id: '' };
    if (p.fechada !== undefined && r.fechadas && listas) { (listas.fechadas || (listas.fechadas = {}))[a.banco] = r.fechadas; }
    if (dados && mesAtual === a.mes) { dados.faturas[a.banco] = { real: r.real, paga: r.paga }; desenhar(); }
    if (!exemplo) guarda.limpar('dados.');
    if (r.volta) guarda.por('volta', { id: r.volta, em: Date.now(), texto: 'Fatura ' + a.banco + ' e a situação de ' + r.qtd + (r.qtd === 1 ? ' compra' : ' compras') });
    if (faturaAberta === a) $('fatura').close();
    const ok = 'Fatura ' + a.banco + (r.paga ? ' paga' : ' salva') + (p.fechada !== undefined && r.fechadas ? (p.fechada ? ' e marcada como fechada' : ' e reaberta') : '');
    avisar(exemplo ? 'Exemplo: a planilha não muda.' : (p.compras && r.qtd === undefined) || (p.fechada !== undefined && !r.fechadas) ? ok + ', mas ' + (p.fechada !== undefined && !r.fechadas ? 'a marca de fechada não foi gravada' : 'as compras não mudaram') + ': falta atualizar o App.gs.'
      : ok + (r.qtd ? ' e ' + r.qtd + (r.qtd === 1 ? ' compra em ' : ' compras em ') + p.compras + '.' : '.'), r.volta ? voltarAtras : null);
    if (!exemplo) carregar(true);
  } catch (err) { if (faturaAberta === a && $('fatura').open) mostrarErro('t-erro', err.message); else avisar(err.message); }
  $('t-ir').disabled = false; $('t-ir').textContent = 'Salvar';
};

/* ---------- Enviar resumo por WhatsApp ou Telegram ---------- */
function textoResumo(d, q, comLista) {
  const itens = d.itens.filter((x) => x.quem === q && !x.entrada);
  const soma = (l) => l.reduce((t, x) => t - x.valor, 0);
  const porVenc = {};
  itens.forEach((x) => (porVenc[x.venc] || (porVenc[x.venc] = [])).push(x));
  const partes = ['Resumo ' + (q === 'Mocinha' ? 'da Mocinha' : q === 'Pai' ? 'do Pai' : 'dos meus gastos') + ', ' + nomeMes(d.mes).toLowerCase().replace(' ', ' de ')];
  Object.keys(porVenc).sort().forEach((v) => {
    const l = porVenc[v].sort((a, b) => a.data.localeCompare(b.data));
    partes.push('Vencimento ' + br(v) + ': ' + real(soma(l)) + (comLista ? '\n' + l.map((x) =>
      '• ' + [br(x.data), x.desc || x.sub].filter(Boolean).join(' ') + (x.banco ? ' (' + x.banco + ')' : '') + ': ' + (x.valor > 0 ? 'estorno de ' + real(x.valor) : real(-x.valor))).join('\n') : ''));
  });
  partes.push('Total: ' + real(soma(itens)) + ' (' + itens.length + (itens.length === 1 ? ' lançamento)' : ' lançamentos)'));
  // o espaço especial de "R$ 1,00" vira espaço comum
  return partes.join('\n\n').replace(/\u00a0/g, ' ');
}
// No celular abre direto o aplicativo; no computador, a versão web.
const CELULAR = /iPhone|iPad|Android/i.test(navigator.userAgent);
function linksEnvio() {
  const t = encodeURIComponent($('e-texto').value);
  $('e-zap').href = (CELULAR ? 'whatsapp://send?text=' : 'https://web.whatsapp.com/send?text=') + t;
  $('e-tg').href = (CELULAR ? 'tg://msg_url?url=' : 'https://t.me/share/url?url=') + t;
  ['e-zap', 'e-tg'].forEach((i) => { if (CELULAR) $(i).removeAttribute('target'); });
}
function textoSaldo() {
  const s = saldoReceber(quem), total = arred(s.falta + s.antes);
  return ('\n\nJá recebi: ' + real(s.recebido) + (s.antes > 0 ? '\nDe meses anteriores: ' + real(s.antes) : s.antes < 0 ? '\nCrédito de meses anteriores: ' + real(-s.antes) : '')
    + (total > 0 ? '\nFalta: ' + real(total) : total < 0 ? '\nCrédito: ' + real(-total) : '\nTudo certo, não falta nada.')).replace(/\u00a0/g, ' ');
}
function montarEnvio() { $('e-texto').value = textoResumo(dados, quem, seg('e-tipo') === 'lista') + (!$('e-saldo-c').hidden && seg('e-saldo') === 'sim' ? textoSaldo() : ''); $('e-texto').scrollTop = 0; linksEnvio(); }
function abrirEnvio() {
  $('e-titulo').textContent = quem === 'Eu' ? 'Enviar meu resumo' : 'Enviar resumo para ' + (quem === 'Pai' ? 'o Pai' : 'a Mocinha');
  const s = DEVEDORES.includes(quem) && dados.receber ? saldoReceber(quem) : null;
  $('e-saldo-c').hidden = !s || (!s.recebido && !s.antes);
  porSeg('e-saldo', 'nao');
  montarEnvio();
  $('enviar').showModal();
  $('e-titulo').tabIndex = -1; $('e-titulo').focus();
}
ligarSeg('e-tipo', montarEnvio);
ligarSeg('e-saldo', montarEnvio);
$('e-texto').addEventListener('input', linksEnvio);
$('e-fechar').onclick = () => $('enviar').close();
$('e-copiar').onclick = async () => {
  try { await navigator.clipboard.writeText($('e-texto').value); } catch (e) { $('e-texto').select(); document.execCommand('copy'); }
  $('enviar').close(); avisar('Texto copiado.');
};

/* ---------- Lançar: formulário ---------- */
function opcoes(sel, itens, atual, vazio) {
  sel.replaceChildren();
  if (vazio) sel.append(new Option(vazio, ''));
  itens.forEach((i) => sel.append(new Option(i, i)));
  sel.value = itens.includes(atual) ? atual : '';
  if (!vazio && !sel.value && itens.length) sel.value = itens[0];
}
function montarListas() {
  if (!listas) return;
  const entrada = seg('f-tipo') === 'entrada';
  const cats = listas.ordem.filter((c) => entrada || !/^Renda/i.test(c));
  if (entrada) cats.sort((a, b) => /^Renda/i.test(b) - /^Renda/i.test(a));
  opcoes($('f-cat'), cats, $('f-cat').value, 'Escolha');
  montarSub();
  const novo = !$('f-inst').options.length; // primeira vez: sugere o último banco usado
  opcoes($('f-inst'), listas.insts.map((i) => i.nome), novo && !exemplo ? guarda.ler('inst') : $('f-inst').value, 'Escolha');
  previa();
}
function montarSub(atual) {
  const entrada = seg('f-tipo') === 'entrada';
  const subs = ((listas && listas.cats[$('f-cat').value]) || []).filter((s) => entrada || s !== 'Resgate');
  opcoes($('f-sub'), subs, atual || $('f-sub').value, subs.length === 1 ? '' : 'Escolha');
}
const centavos = () => Number($('f-valor').value.replace(/\D/g, '')) || 0;
function porValor(c) { $('f-valor').value = c ? new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 }).format(c / 100) : ''; }
const parcelas = () => Math.floor(Number($('f-parc').value)) || 1;

// Mesma regra do robô e do App.gs. Banco sem fatura marcada como fechada: mês seguinte, no dia de vencimento.
// Banco com marcas: a fatura aberta é a seguinte à última fechada (só se destoar no máximo 1 mês da regra de sempre
// e se a compra for dos últimos 10 dias; do contrário vale a regra de sempre).
const mesesDe = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
function faturaAberta_(banco, dataISO) {
  const b = listas && listas.insts.find((i) => i.nome === banco);
  if (!b || !dataISO) return '';
  const base = somaMes(dataISO.slice(0, 7), 1);
  const f = listas.fechadas && listas.fechadas[banco], chaves = f ? Object.keys(f).sort() : [];
  let v = base;
  if (chaves.length) {
    const h = hojeISO(), dias = (Date.UTC(+h.slice(0, 4), +h.slice(5, 7) - 1, +h.slice(8)) - Date.UTC(+dataISO.slice(0, 4), +dataISO.slice(5, 7) - 1, +dataISO.slice(8))) / 864e5;
    const p = somaMes(chaves[chaves.length - 1], 1), dif = mesesDe(p) - mesesDe(base);
    if (dias <= 10 && dif !== 0 && Math.abs(dif) <= 1) v = p;
  }
  return diaNoMes(v, b.dia);
}
function vencimento() {
  if ($('f-venc').value) return $('f-venc').value;
  const data = $('f-data').value;
  if (!data) return '';
  if (seg('f-forma') === 'Conta') return data;
  return faturaAberta_($('f-inst').value, data);
}
function previa() {
  // conta fixa (água, luz, boleto) pode não ter banco; cartão sempre tem
  if ($('f-inst').options.length) $('f-inst').options[0].textContent = seg('f-forma') === 'Conta' ? 'Nenhum' : 'Escolha';
  const n = parcelas();
  $('f-cada-c').hidden = n < 2;
  const c = centavos(), v = vencimento();
  if (!c) { $('f-previa').textContent = ''; return; }
  const cada = n > 1 && seg('f-cada') === 'total' ? c / n : c;
  $('f-previa').textContent = (n > 1 ? n + ' parcelas de ' + real(cada / 100) + (v ? ', a primeira vence em ' : '') : v ? 'Vence em ' : '') + (v ? br(v) + '/' + v.slice(0, 4) : '') + (n > 1 || v ? '.' : '');
}
$('f-valor').addEventListener('input', () => { porValor(Math.min(centavos(), 999999999)); });
$('f-cat').onchange = () => montarSub();
$('l-form').addEventListener('input', () => { mostrarErro('f-erro'); previa(); });
ligarSeg('f-tipo', montarListas);
ligarSeg('f-forma', (v) => { if (!editando) porSeg('f-status', v === 'Conta' ? 'Pago' : 'Pendente'); previa(); });
ligarSeg('f-cada', previa);
ligarSeg('f-resp'); ligarSeg('f-status');

function limparForm() {
  ['f-valor', 'f-desc', 'f-forn', 'f-venc'].forEach((i) => { $(i).value = ''; });
  $('f-parc').value = 1; $('f-data').value = hojeISO(); $('f-cat').value = ''; $('f-mais').open = false;
  porSeg('f-tipo', 'gasto'); porSeg('f-forma', 'Cartão'); porSeg('f-cada', 'total'); porSeg('f-resp', 'Eu'); porSeg('f-status', 'Pendente');
  mostrarErro('f-erro'); $('f-inst').replaceChildren(); montarListas();
}
function preencher(it) {
  limparForm();
  porSeg('f-tipo', it.entrada ? 'entrada' : 'gasto'); montarListas();
  $('f-cat').value = it.categoria; montarSub(it.subcategoria);
  // parcelado: mostra o total, para não perder centavos na divisão
  porValor(Math.round(it.valor * it.parcelas * 100)); $('f-parc').value = it.parcelas;
  $('f-desc').value = it.descricao; $('f-forn').value = it.fornecedor; $('f-inst').value = it.instituicao;
  $('f-data').value = it.data; $('f-venc').value = it.vencimento;
  porSeg('f-forma', it.forma); porSeg('f-resp', it.responsavel); porSeg('f-status', it.status);
  $('f-mais').open = !!(it.fornecedor || it.vencimento);
  previa();
}
function lerForm() {
  const c = centavos(), n = parcelas();
  if (!c) throw new Error('Digite o valor.');
  if (!$('f-desc').value.trim()) throw new Error('Digite a descrição.');
  if (!$('f-cat').value || !$('f-sub').value) throw new Error('Escolha a categoria e a subcategoria.');
  if (!$('f-inst').value && seg('f-forma') === 'Cartão') throw new Error('Escolha o banco do cartão. Se for conta fixa, boleto ou Pix, marque "Conta ou Pix".');
  if (!$('f-data').value) throw new Error('Escolha a data da compra.');
  if (n < 1 || n > 60) throw new Error('As parcelas vão de 1 a 60.');
  return {
    data: $('f-data').value, descricao: $('f-desc').value.trim(), fornecedor: $('f-forn').value.trim(),
    valor: (n > 1 && seg('f-cada') === 'total' ? c / n : c) / 100, entrada: seg('f-tipo') === 'entrada', parcelas: n,
    categoria: $('f-cat').value, subcategoria: $('f-sub').value, forma: seg('f-forma'), instituicao: $('f-inst').value,
    responsavel: seg('f-resp'), status: seg('f-status'), vencimento: $('f-venc').value
  };
}

/* ---------- Lançar: gravar ---------- */
let pedido = { corpo: '', id: '' };
// Enquanto o conteúdo não muda, a nova tentativa usa o mesmo número: o script não grava duas vezes.
function idDo(itens) {
  const corpo = JSON.stringify(itens);
  if (pedido.corpo !== corpo) pedido = { corpo, id: Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint32Array(3)), (x) => x.toString(36)).join('') };
  return pedido.id;
}
async function gravar(itens, botao, erroId) {
  const rotulo = botao.textContent;
  mostrarErro(erroId);
  botao.disabled = true; botao.textContent = 'Gravando…';
  try {
    const id = idDo(itens);
    let r;
    try { r = await pedir({ acao: 'gravar', itens, id }); } catch (err) {
      if (!err.duplicado) throw err;
      const quais = err.duplicado.map((i) => itens[i].descricao + ', ' + real(itens[i].valor)).join('\n');
      if (!confirm('Já existe um lançamento com a mesma data, valor e banco:\n' + quais + '\n\nGravar mesmo assim?')) return false;
      r = await pedir({ acao: 'gravar', itens, id, confirmado: true });
    }
    pedido = { corpo: '', id: '' };
    if (!exemplo) { guarda.limpar('dados.'); const b = itens[itens.length - 1].instituicao; if (b) guarda.por('inst', b); guarda.por('ultimo', itens.map((i) => i.descricao + ', ' + (i.parcelas > 1 ? i.parcelas + 'x ' : '') + real(i.valor)).join('\n')); }
    avisar(exemplo ? 'Exemplo: nada foi gravado.' : r.qtd > 1 ? r.qtd + ' linhas gravadas na planilha.' : 'Gravado na planilha.', exemplo ? null : desfazer);
    mesAtual = r.mes; quem = 'Todos'; carregar();
    return true;
  } catch (err) {
    mostrarErro(erroId, err.semResposta ? err.message + ' Toque em gravar de novo: se já tiver sido gravado, não duplica.' : err.message);
    return false;
  } finally { botao.disabled = false; botao.textContent = rotulo; }
}
async function desfazer() {
  avisar('Desfazendo…');
  try {
    const r = await pedir({ acao: 'desfazer' });
    guarda.limpar('dados.'); guarda.limpar('ultimo');
    avisar(r.qtd > 1 ? r.qtd + ' linhas apagadas.' : 'Lançamento apagado.'); carregar();
  } catch (err) { avisar(err.message); }
}
$('l-desfazer').onclick = () => {
  if (exemplo) return avisar('Exemplo: não há nada para desfazer.');
  const u = guarda.ler('ultimo');
  if (confirm('Apagar da planilha o último lançamento feito pelo app?' + (u ? '\n\n' + u : ''))) desfazer();
};
$('l-form').onsubmit = async (e) => {
  e.preventDefault();
  if (editando) return salvarCorrecao();
  let it;
  try { it = lerForm(); } catch (err) { return mostrarErro('f-erro', err.message); }
  if (await gravar([it], $('f-ir'), 'f-erro')) {
    limparForm();
    if (fila.length) { porModo('texto'); listarFila(); } else abrir('resumo');
  }
};

/* ---------- Lançar: escrever ou colar ---------- */
let fila = [];
function porModo(m) { porSeg('l-modo', m); $('l-texto').hidden = m !== 'texto'; $('l-form').hidden = m !== 'form'; }
ligarSeg('l-modo', porModo);
$('x-ir').onclick = async () => {
  const b = $('x-ir');
  if (!$('x-texto').value.trim()) return mostrarErro('x-erro', 'Escreva o gasto ou cole a mensagem do banco.');
  mostrarErro('x-erro'); b.disabled = true; b.textContent = 'Lendo…';
  try {
    const r = await pedir({ acao: 'interpretar', texto: $('x-texto').value });
    $('x-texto').value = '';
    if (r.itens.length === 1 && !fila.length) { preencher(r.itens[0]); porModo('form'); window.scrollTo(0, 0); } else { fila = fila.concat(r.itens).slice(0, 10); listarFila(); }
  } catch (err) { mostrarErro('x-erro', err.message); }
  b.disabled = false; b.textContent = 'Interpretar';
};
function listarFila() {
  const l = $('x-lista');
  l.replaceChildren();
  if (!fila.length) return;
  l.append(el('h2', { textContent: 'Confira antes de gravar' }), el('p', { className: 'apoio', textContent: 'Toque em um item para corrigir.' }));
  fila.forEach((it, i) => {
    const abrirItem = el('button', { type: 'button', className: 'abrir', onclick: () => { fila.splice(i, 1); preencher(it); porModo('form'); listarFila(); window.scrollTo(0, 0); } },
      it.descricao, el('small', { textContent: [br(it.data), it.instituicao, it.categoria + ' › ' + it.subcategoria, it.responsavel !== 'Eu' ? it.responsavel : ''].filter(Boolean).join(', ') }));
    const tirar = el('button', { type: 'button', className: 'tirar', textContent: '×', onclick: () => { fila.splice(i, 1); listarFila(); } });
    tirar.setAttribute('aria-label', 'Tirar ' + it.descricao);
    l.append(el('div', { className: 'item' }, abrirItem, el('em', { textContent: (it.parcelas > 1 ? it.parcelas + 'x ' : '') + (it.entrada ? '+ ' : '') + real(it.valor) }), tirar));
  });
  const b = el('button', { type: 'button', className: 'bt principal', textContent: fila.length > 1 ? 'Gravar os ' + fila.length : 'Gravar' });
  b.onclick = async () => { if (await gravar(fila, b, 'x-erro')) { fila = []; listarFila(); porModo('form'); abrir('resumo'); } };
  l.append(b);
}

/* ---------- Dados de exemplo (inventados) ---------- */
function apiExemplo(p) {
  const mes = p.mes || hojeISO().slice(0, 7);
  const L = { ordem: ['Alimentação', 'Transporte', 'Moradia', 'Saúde', 'Lazer', 'Renda Principal'],
    cats: { 'Alimentação': ['Mercado', 'Restaurante', 'Outros'], Transporte: ['Combustível', 'Aplicativo', 'Outros'], Moradia: ['Energia', 'Internet', 'Outros'], 'Saúde': ['Farmácia', 'Outros'], Lazer: ['Streaming', 'Outros'], 'Renda Principal': ['Renda Principal'] },
    insts: [{ nome: 'Banco A', dia: 9 }, { nome: 'Banco B', dia: 15 }] };
  if (p.acao === 'corrigir' || p.acao === 'apagar') return Promise.resolve({ ok: true, qtd: 1 });
  if (p.acao === 'receber' || p.acao === 'apagarRecebimento') return Promise.resolve({ ok: true });
  if (p.acao === 'fatura') return Promise.resolve(Object.assign({ ok: true, real: p.real, paga: p.paga }, p.fechada === undefined ? {} : { fechada: p.fechada, fechadas: p.fechada ? { [p.mes]: true } : {} }));
  if (p.acao === 'gravar') return Promise.resolve({ ok: true, qtd: 1, mes });
  if (p.acao === 'interpretar') return Promise.reject(new Error('No exemplo a leitura de mensagens fica desligada.'));
  const x = (d, desc, valor, cat, sub, banco, q, o) => Object.assign({ marca: 'exemplo', linha: 2, data: somaMes(mes, -1) + '-' + d, venc: mes + '-09', desc, forn: '', valor, cat, sub, cartao: true, renda: false, entrada: false, banco, quem: q || 'Eu', pendente: true }, o);
  return Promise.resolve({ ok: true, mes, listas: L, anterior: { Eu: 1410, Pai: 180, Mocinha: 95 },
    receber: { devido: { Pai: { [mes]: 96.4 }, Mocinha: { [mes]: 64.6 } }, recebidos: [{ linha: 2, marca: 'x', data: mes + '-10', mes, quem: 'Mocinha', valor: 30 }] },
    faturas: { 'Banco A': { real: 812.4, paga: false }, 'Banco B': { real: 310, paga: true } },
    itens: [
      x('05', 'Mercado', -412.3, 'Alimentação', 'Mercado', 'Banco A'), x('12', 'Almoço', -58.9, 'Alimentação', 'Restaurante', 'Banco A'),
      x('08', 'Gasolina', -190, 'Transporte', 'Combustível', 'Banco B'), x('17', 'Corrida', -24.7, 'Transporte', 'Aplicativo', 'Banco B', 'Mocinha'),
      x('20', 'Farmácia', -96.4, 'Saúde', 'Farmácia', 'Banco A', 'Pai'), x('02', 'Streaming', -39.9, 'Lazer', 'Streaming', 'Banco A', 'Mocinha'),
      x('10', 'Energia', -228.15, 'Moradia', 'Energia', 'Banco A', 'Eu', { cartao: false }), x('10', 'Internet', -99.9, 'Moradia', 'Internet', 'Banco A', 'Eu', { cartao: false, pendente: false }),
      x('05', 'Salário', 3200, 'Renda Principal', 'Renda Principal', 'Banco A', 'Eu', { cartao: false, renda: true, entrada: true, pendente: false })
    ] });
}

/* ---------- Tela bloqueada: código de 6 números ou Face ID ---------- */
// O código e o Face ID abrem o cofre de verdade: sem um deles, o que está guardado no aparelho não pode ser lido.
// Tempo sem usar, com o app aberto ou fora dele, até pedir o código de novo
const TEMPOS = [1, 5, 15, 60];
const folga = () => { const t = guarda.ler('tempo'); return (TEMPOS.includes(t) ? t : 60) * 60000; };
const trava = { modo: '', digitos: '', primeiro: '', saiu: 0, toque: Date.now(), ocupado: false, rosto: false };
const b64 = (buf) => { let t = ''; new Uint8Array(buf).forEach((c) => { t += String.fromCharCode(c); }); return btoa(t); };
const deB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const sorteio = (n) => crypto.getRandomValues(new Uint8Array(n));

const chaveAES = (bytes) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function cifrar(chave, bytes) {
  const iv = sorteio(12);
  return { iv: b64(iv), dados: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, bytes)) };
}
const decifrar = async (chave, c) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(c.iv) }, chave, deB64(c.dados)));
async function chaveDoCodigo(codigo, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(codigo), 'PBKDF2', false, ['deriveBits']);
  return chaveAES(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: 600000 }, k, 256));
}
const temCofre = () => !!(disco.ler('cofre') && disco.ler('porta'));
const ANTIGO = disco.ler('cfg') && !temCofre(); // versão anterior: dados sem criptografia, para trazer ao cofre
/** Devolve a chave do cofre se o código estiver certo; senão, null. */
async function abrirPorta(codigo) {
  const p = disco.ler('porta');
  try { return await decifrar(await chaveDoCodigo(codigo, deB64(p.sal)), p); } catch (e) { return null; }
}
async function usarChave(chave) {
  segredos = JSON.parse(new TextDecoder().decode(await decifrar(await chaveAES(chave), disco.ler('cofre'))));
  dek = chave;
}
async function codigoAntigoOk(codigo) {
  const c = disco.ler('codigo');
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(codigo), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deB64(c.sal), iterations: 150000 }, k, 256)) === c.marca;
}
async function criarPorta(codigo) {
  if (!dek) dek = sorteio(32);
  const sal = sorteio(16);
  const porta = Object.assign({ sal: b64(sal) }, await cifrar(await chaveDoCodigo(codigo, sal), dek));
  salvarCofre(); await filaCofre;
  if (!disco.ler('cofre') || !disco.por('porta', porta)) return false;
  // só depois de o cofre estar pronto, apaga o que a versão anterior deixou sem criptografia
  disco.chaves().filter((k) => PARTICULAR.test(k) || k === 'codigo').forEach(disco.tirar);
  return true;
}

const TITULOS = { abrir: 'Digite seu código', criar: 'Crie um código de 6 números', repetir: 'Digite o mesmo código outra vez', atual: 'Digite o código atual', antigo: 'Digite seu código de 4 números' };
const digitosDo = (modo) => (modo === 'antigo' ? 4 : 6);
function modoTrava(modo) {
  trava.modo = modo; trava.digitos = '';
  $('k-titulo').textContent = TITULOS[modo];
  $('k-pontos').replaceChildren(...Array.from({ length: digitosDo(modo) }, () => el('i')));
  $('k-esqueci').hidden = modo !== 'abrir' && modo !== 'antigo';
  $('k-cancelar').hidden = !(modo === 'atual' || ((modo === 'criar' || modo === 'repetir') && temCofre()));
  $('k-rosto').style.visibility = modo === 'abrir' && guarda.ler('rosto') ? 'visible' : 'hidden';
  pontos();
  if (!$('trava').open) { $('trava').showModal(); $('trava').focus(); }
}
function pontos() {
  const n = trava.digitos.length;
  $('k-pontos').querySelectorAll('i').forEach((p, i) => p.classList.toggle('cheio', i < n));
  $('k-pontos').setAttribute('aria-label', n ? n + ' de ' + digitosDo(trava.modo) + ' números digitados' : 'Nenhum número digitado');
}
const erroTrava = (t) => { $('k-erro').textContent = t || ''; };
/** Só cobre a tela (ao sair do app por pouco tempo). */
function cobrir() { erroTrava(''); modoTrava('abrir'); esperar(); }
/** Bloqueia de verdade: tira da memória e da tela o endereço, a senha e os gastos. */
function trancar() {
  document.querySelectorAll('dialog[open]').forEach((d) => { if (d.id !== 'trava') d.close(); });
  vez++; cfg = null; dek = null; segredos = {}; dados = null; listas = null;
  $('r-corpo').replaceChildren(); $('x-lista').replaceChildren(); $('e-texto').value = ''; $('aviso').hidden = true;
  cobrir();
}
function criarCodigo() { erroTrava(''); if (!temCofre()) modoTrava('criar'); }
function destrancar() { trava.toque = Date.now(); trava.modo = ''; trava.digitos = ''; trava.primeiro = ''; erroTrava(''); $('trava').close(); }
/** Depois do código ou do Face ID: põe os dados de volta na memória e na tela. */
function entrar() {
  const voltando = !!cfg;
  destrancar(); mostrarRosto();
  if (voltando) return;
  cfg = guarda.ler('cfg'); mesAtual = guarda.ler('mes') || ''; listas = guarda.ler('listas');
  if (!cfg || !URL_OK.test(cfg.url || '')) { abrir('conectar'); return; }
  if (!$('t-lancar').hidden && listas && !editando) { montarListas(); carregar(); return; } // havia um lançamento sendo digitado
  abrir('resumo'); carregar();
}
// a tecla Esc não pode fechar a tela bloqueada
$('trava').addEventListener('cancel', (e) => e.preventDefault());
$('trava').addEventListener('close', () => { if (trava.modo) $('trava').showModal(); });

let relogioTrava;
function esperar() {
  clearTimeout(relogioTrava);
  const e = guarda.ler('erros'), falta = e ? Math.ceil((e.ate - Date.now()) / 1000) : 0;
  const preso = falta > 0 && ['abrir', 'atual', 'antigo'].includes(trava.modo);
  $('k-teclas').querySelectorAll('[data-n]').forEach((b) => { b.disabled = preso; });
  if (preso) { erroTrava('Muitas tentativas. Espere ' + falta + (falta === 1 ? ' segundo.' : ' segundos.')); relogioTrava = setTimeout(esperar, 1000); } else if (/^Muitas/.test($('k-erro').textContent)) erroTrava('');
  return preso;
}
async function digitar(n) {
  const total = digitosDo(trava.modo);
  if (trava.ocupado || !trava.modo || trava.digitos.length >= total || esperar()) return;
  erroTrava('');
  trava.digitos += n; pontos();
  if (trava.digitos.length < total) return;
  trava.ocupado = true;
  const codigo = trava.digitos, modo = trava.modo;
  try {
    if (modo === 'criar') {
      if (/^(\d)\1+$/.test(codigo) || '01234567890'.includes(codigo) || '09876543210'.includes(codigo)) { modoTrava('criar'); erroTrava('Código fácil demais. Escolha outro.'); return; }
      await new Promise((r) => setTimeout(r, 150)); trava.primeiro = codigo; modoTrava('repetir'); return;
    }
    if (modo === 'repetir') {
      if (codigo !== trava.primeiro) { modoTrava('criar'); erroTrava('Os códigos não são iguais. Comece de novo.'); return; }
      erroTrava('Protegendo…');
      if (!await criarPorta(codigo)) { modoTrava('criar'); erroTrava('Não consegui guardar o código neste aparelho.'); return; }
      entrar(); avisar('Código criado.');
      return;
    }
    erroTrava('Abrindo…');
    let certo;
    if (modo === 'antigo') certo = await codigoAntigoOk(codigo);
    else {
      const chave = await abrirPorta(codigo);
      if (chave && !dek) await usarChave(chave);
      certo = !!chave;
    }
    if (certo) {
      guarda.limpar('erros'); erroTrava('');
      if (modo === 'antigo') { trazerAntigos(); modoTrava('criar'); erroTrava('Seus dados agora ficam criptografados.'); } else if (modo === 'atual') modoTrava('criar'); else entrar();
      return;
    }
    const n5 = ((guarda.ler('erros') || {}).n || 0) + 1;
    // a partir do 5º erro: 30 s, 1 min, 2 min... até 15 min
    guarda.por('erros', { n: n5, ate: n5 < 5 ? 0 : Date.now() + Math.min(900, 30 * 2 ** (n5 - 5)) * 1000 });
    trava.digitos = ''; pontos(); erroTrava('Código errado.'); esperar();
  } catch (e) {
    trava.digitos = ''; pontos(); erroTrava('Não consegui abrir. Tente de novo.');
  } finally { trava.ocupado = false; }
}
$('k-teclas').addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) digitar(b.dataset.n); });
$('k-apagar').onclick = () => { if (!trava.ocupado) { trava.digitos = trava.digitos.slice(0, -1); pontos(); } };
$('trava').addEventListener('keydown', (e) => { if (/^\d$/.test(e.key)) digitar(e.key); else if (e.key === 'Backspace') $('k-apagar').click(); });
$('k-cancelar').onclick = destrancar;
$('k-esqueci').onclick = () => {
  if (!confirm('Para criar outro código, o app vai apagar deste aparelho o endereço, a senha e os dados guardados. A planilha não muda.\n\nDepois é só conectar de novo com o endereço /exec e a APP_SENHA. Continuar?')) return;
  guarda.limpar(''); location.reload();
};
$('r-trancar').onclick = trancar;
$('r-codigo').onclick = () => { erroTrava(''); modoTrava('atual'); esperar(); };

// Traz para a memória o que a versão anterior deixou sem criptografia; criarPorta guarda no cofre e apaga o original
function trazerAntigos() {
  disco.chaves().filter((k) => PARTICULAR.test(k)).forEach((k) => { segredos[k] = disco.ler(k); });
  disco.tirar('rosto'); // o Face ID antigo só cobria a tela; o novo abre o cofre
}

// Face ID ou Touch ID: o aparelho entrega uma chave que só sai com o seu rosto, e ela abre o cofre
async function mostrarRosto() {
  let tem = false;
  try { tem = !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { /* sem suporte */ }
  $('r-rosto').hidden = !tem || exemplo || !temCofre();
  $('r-rosto').textContent = guarda.ler('rosto') ? 'Desativar Face ID' : 'Ativar Face ID';
}
async function chaveDoRosto(id, sal) {
  const r = await navigator.credentials.get({ publicKey: { challenge: sorteio(32),
    allowCredentials: [{ type: 'public-key', id: deB64(id), transports: ['internal'] }], userVerification: 'required', timeout: 60000,
    extensions: { prf: { eval: { first: deB64(sal) } } } } });
  const x = r.getClientExtensionResults().prf;
  return x && x.results && x.results.first ? chaveAES(await crypto.subtle.digest('SHA-256', x.results.first)) : null;
}
$('r-rosto').onclick = async () => {
  if (guarda.ler('rosto')) { guarda.limpar('rosto'); mostrarRosto(); return avisar('Face ID desativado.'); }
  trava.rosto = true;
  try {
    const sal = b64(sorteio(32));
    const c = await navigator.credentials.create({ publicKey: {
      challenge: sorteio(32), rp: { name: 'Meus Gastos' },
      user: { id: sorteio(16), name: 'Meus Gastos', displayName: 'Meus Gastos' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' }, timeout: 60000,
      extensions: { prf: { eval: { first: deB64(sal) } } } } });
    const x = c.getClientExtensionResults().prf || {};
    const chave = x.results && x.results.first ? await chaveAES(await crypto.subtle.digest('SHA-256', x.results.first))
      : x.enabled ? await chaveDoRosto(b64(c.rawId), sal) : null;
    if (!chave || !dek) throw new Error('sem chave');
    guarda.por('rosto', Object.assign({ id: b64(c.rawId), sal }, await cifrar(chave, dek)));
    mostrarRosto(); avisar('Face ID ativado.');
  } catch (e) { avisar('Este aparelho não ativou o Face ID protegido. O código continua valendo.'); }
  trava.rosto = false;
};
async function abrirComRosto() {
  const f = guarda.ler('rosto');
  if (trava.rosto || trava.modo !== 'abrir' || !f || !f.dados) return;
  trava.rosto = true; erroTrava('');
  try {
    const k = await chaveDoRosto(f.id, f.sal);
    const chave = await decifrar(k, f);
    if (trava.modo === 'abrir') { if (!dek) await usarChave(chave); guarda.limpar('erros'); entrar(); }
  } catch (e) { if (trava.modo === 'abrir') erroTrava('Use o código para entrar.'); }
  trava.rosto = false;
}
$('k-rosto').onclick = abrirComRosto;

$('r-tempo').value = String(folga() / 60000);
$('r-tempo').onchange = () => { guarda.por('tempo', Number($('r-tempo').value)); avisar('O app pede o código depois de ' + $('r-tempo').selectedOptions[0].textContent + ' sem uso.'); };
// App aberto e parado na tela: conta desde o último toque
['pointerdown', 'keydown', 'scroll', 'input'].forEach((t) => document.addEventListener(t, () => { trava.toque = Date.now(); }, { capture: true, passive: true }));
setInterval(() => {
  if (!cfg || exemplo || trava.modo || trava.rosto || document.hidden || !temCofre()) return;
  if (Date.now() - trava.toque > folga()) trancar();
}, 5000);

// Ao sair do app, cobre a tela na hora; ao voltar, decide se pede o código
document.addEventListener('visibilitychange', () => {
  if (!cfg || exemplo || trava.rosto || !temCofre()) return;
  if (document.hidden) { if (!trava.modo) { trava.saiu = trava.toque; cobrir(); } } else if (trava.saiu) {
    const fora = Date.now() - trava.saiu;
    trava.saiu = 0;
    if (trava.modo !== 'abrir') return;
    if (fora < folga()) { destrancar(); if (!$('t-resumo').hidden) carregar(); } else { trancar(); abrirComRosto(); }
  } else if (!trava.modo && !$('t-resumo').hidden) carregar();
});

/* ---------- Início ---------- */
limparForm();
guarda.limpar('uso');
if (temCofre()) { abrir('conectar'); cobrir(); abrirComRosto(); } else if (ANTIGO) {
  abrir('conectar'); erroTrava('');
  if (disco.ler('codigo')) { modoTrava('antigo'); esperar(); } else { trazerAntigos(); modoTrava('criar'); }
} else abrir('conectar');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

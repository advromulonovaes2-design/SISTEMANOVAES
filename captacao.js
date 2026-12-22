'use strict';
/* =====================================================================
   Captação: do primeiro contato ao contrato assinado. Os contatos entram
   sozinhos pelas páginas previdenciario.html e criminal.html ou são
   anotados à mão (WhatsApp, Instagram, indicação).
   As mensagens prontas seguem o Provimento 205/2021 da OAB: respondem a
   quem procurou o escritório, sem prometer resultado.
   ===================================================================== */
const CP_ETAPAS=[['novo','Novos'],['triagem','Em triagem'],['consulta','Consulta marcada'],['proposta','Proposta enviada'],['fechado','Contrato assinado']];
const CP_TODAS=[...CP_ETAPAS,['perdido','Não seguiu']];
const CP_ORIGENS=['Google (anúncio)','Google (busca)','Instagram (anúncio)','Instagram','WhatsApp','Indicação','Página do escritório','Outro'];
const CP={area:'',perdidos:false,mes:hojeStr().slice(0,7)};
const ultEtapa=c=>c.etapa||'novo';
const cpPrimeiro=c=>String(c.nome||'').trim().split(/\s+/)[0]||'';
function cpEspera(iso){const m=Math.max(0,Math.round((Date.now()-new Date(iso))/6e4));if(m<60)return`há ${m} min`;const h=Math.round(m/60);if(h<48)return`há ${h} h`;return`há ${Math.round(h/24)} dias`;}
/* data local, para contar o mês certo perto da meia-noite */
const cpMes=iso=>{const d=new Date(iso);return isNaN(d)?'':d.getFullYear()+'-'+pad(d.getMonth()+1);};

FORMS.contatos={t:'Contato',f:[
  {k:'nome',l:'Nome',t:'text',req:1},
  {k:'telefone',l:'WhatsApp (com DDD)',t:'tel',half:1,ph:'91 98888-7777'},
  {k:'cidade',l:'Cidade',t:'text',half:1},
  {k:'area',l:'Área',t:'select',o:['Previdenciário','Criminal','Trabalhista','Outro'],half:1},
  {k:'origem',l:'Como chegou',t:'select',o:['',...CP_ORIGENS],half:1},
  {k:'assunto',l:'Assunto',t:'text',ph:'BPC/LOAS, audiência de custódia…'},
  {k:'urgente',l:'Urgente (pessoa presa ou prazo correndo)',t:'check'},
  {k:'_msgs',t:'html',id:'cpMsgs'},
  {g:'Atendimento'},
  {k:'etapa',l:'Etapa',t:'select',o:CP_TODAS,half:1},
  {k:'responsavelId',l:'Responsável',t:'ref',col:'equipe',lab:m=>m.nome,half:1},
  {k:'retorno',l:'Próximo retorno',t:'date',half:1,hint:'Aparece no Assistente quando chegar o dia.'},
  {k:'motivo',l:'Por que não seguiu',t:'select',o:['','Não respondeu mais','Não tem direito','Fechou com outro escritório','Honorários','Fora da nossa área','Conflito de interesse','Outro'],half:1,show:f=>f.etapa==='perdido'},
  {k:'obs',l:'Anotações',t:'area',hint:'Anote só o necessário. O relato completo do caso fica para a consulta.'}],
  beforeSave(v,id){
    v.telefone=digits(v.telefone).replace(/^55(?=\d{10,11}$)/,'');
    const a=id?byId('contatos',id):null;if(!a||ultEtapa(a)!==v.etapa)Object.assign(v,cpMarcas(a||{},v.etapa));},
  after(v){const b=$('#cpMsgs');if(!b)return;const chave=[v.nome,v.telefone,v.area,SH.id].join('|');if(b.dataset.k===chave)return;b.dataset.k=chave;b.innerHTML=cpMsgsHtml(v);}};

function cpMarcas(a,etapa){
  const agora=new Date().toISOString(),o={etapaEm:agora};
  if(etapa!=='novo'&&!a.respondidoEm)o.respondidoEm=agora;
  o.fechadoEm=etapa==='fechado'?(a.fechadoEm||agora):'';
  return o;
}

/* ---------- mensagens prontas de WhatsApp ---------- */
function cpMensagens(c){
  const n=cpPrimeiro(c),oi=`Olá${n?', '+n:''}!`,esc_=S.config.nome||NOME_PADRAO,crim=c.area==='Criminal';
  const eq=byId('equipe',c.responsavelId)||S.equipe.find(m=>String(m.email||'').toLowerCase()===meuEmail());
  const eu=eq&&eq.nome?`Aqui é ${eq.nome}, do ${esc_}.`:`Aqui é do ${esc_}.`;
  return [
    ['Primeira resposta',crim
      ?`${oi} ${eu} Recebemos seu contato.\n\nPara agir rápido, me responda por favor:\n1. A pessoa está presa agora? Em qual delegacia ou unidade?\n2. Nome completo dela\n3. Já tem audiência ou data marcada?\n\nPor segurança, não conte os detalhes do que aconteceu por mensagem. Isso a gente conversa pessoalmente ou por ligação.`
      :`${oi} ${eu} Recebemos seu contato.\n\nPara entender o seu caso, me responda por favor:\n1. O pedido é para você ou para outra pessoa?\n2. Já fez pedido no INSS? Qual foi a resposta?\n3. Se foi negado, em que data você ficou sabendo?\n\nNão envie a sua senha do gov.br por mensagem.`],
    ['Marcar consulta',`${oi} Pelo que você contou, o próximo passo é uma conversa com o advogado para analisar os documentos.\n\nTemos estes horários: [dia e hora] ou [dia e hora]. Pode ser no escritório (Av. Senador Lemos, 791, Ed. Síntese Plaza, Loja 23, Umarizal, Belém) ou por vídeo.\n\nQual fica melhor?`],
    ['Pedir documentos',crim
      ?`${oi} Para a consulta, separe o que tiver:\n• RG e CPF\n• Comprovante de residência\n• Intimação, boletim de ocorrência ou número do processo\n• Comprovante de trabalho\n\nSe faltar algum, venha assim mesmo.`
      :`${oi} Para a consulta, separe o que tiver:\n• RG, CPF e comprovante de residência\n• Carteira de trabalho e carnês\n• Carta de resposta do INSS\n• Laudos e exames, se o caso for de saúde\n• Folha do CadÚnico, se for BPC\n\nSe faltar algum, venha assim mesmo.`],
    ['Enviar proposta',`${oi} Como conversamos, segue a proposta de honorários e o contrato para você ler com calma.\n\nLeia tudo e me diga se ficou alguma dúvida. Lembro que nenhum advogado pode garantir o resultado: o nosso compromisso é com o trabalho e com manter você informado.`],
    ['Retomar conversa',`${oi} ${eu} Passando para saber se ficou alguma dúvida sobre o que conversamos. Se preferir não seguir agora, sem problema, é só me avisar que encerro o atendimento.`]];
}
function cpMsgsHtml(v){
  const wa=foneWa(v.telefone);CP.msgs=cpMensagens(v);
  return `<div class="grouph" style="margin:0 0 8px">Mensagens prontas</div>${CP.msgs.map(([t],i)=>`<div class="cpmsg"><b>${esc(t)}</b><button class="btn sm" type="button" data-cpcopia="${i}">Copiar</button>${wa?`<button class="btn sm pri" type="button" data-cpwa="${i}">WhatsApp</button>`:''}</div>`).join('')}
    <span class="hint">Abre o WhatsApp com o texto pronto. Confira e ajuste antes de enviar.</span>
    ${SH&&SH.id&&!byId('contatos',SH.id)?.clienteId?`<div class="acts"><button class="btn" type="button" data-cpcliente="${esc(SH.id)}">Fechou: cadastrar como cliente</button></div>`:''}`;
}

/* ---------- tela ---------- */
function cpCartao(c){
  const e=ultEtapa(c),i=CP_ETAPAS.findIndex(x=>x[0]===e),wa=foneWa(c.telefone),m=byId('equipe',c.responsavelId);
  const cli=c.clienteId&&byId('clientes',c.clienteId);
  const ret=c.retorno&&e!=='fechado'?`<span class="chip c-${diffDias(c.retorno)<=0?'danger':'mute'}">Retorno ${fmtD(c.retorno).slice(0,5)}</span>`:'';
  return `<div class="card" data-edit="contatos" data-id="${esc(c.id)}" role="button" tabindex="0">
    <div class="t">${esc(c.nome||'Sem nome')}</div>
    <div class="cpsub">${esc([c.assunto,c.cidade].filter(Boolean).join(' · ')||'Sem assunto')}</div>
    <div class="cpchips">${areaChip(c.area)}${c.urgente&&e!=='fechado'&&e!=='perdido'?'<span class="chip c-preso">Urgente</span>':''}${e==='novo'?`<span class="chip c-warn">Chegou ${cpEspera(c.criadoEm)}</span>`:''}${ret}${c.origem?`<span class="chip c-mute">${esc(c.origem)}</span>`:''}${e==='perdido'&&c.motivo?`<span class="chip c-mute">${esc(c.motivo)}</span>`:''}</div>
    <div class="ft"><div class="cpacts">${wa?`<a class="btn sm" href="https://wa.me/${wa}" target="_blank" rel="noopener" data-cplink>WhatsApp</a>`:''}${cli?`<button class="btn sm" type="button" data-cpver="${esc(cli.id)}">Ver cliente</button>`:e==='proposta'||e==='fechado'?`<button class="btn sm pri" type="button" data-cpcliente="${esc(c.id)}">Virar cliente</button>`:''}</div>
      <div class="cpacts"><div class="mv">${i>0?`<button data-cpmv="${CP_ETAPAS[i-1][0]}" data-cid="${esc(c.id)}" type="button" aria-label="Voltar para ${CP_ETAPAS[i-1][1]}">‹</button>`:''}${i>=0&&i<CP_ETAPAS.length-1?`<button data-cpmv="${CP_ETAPAS[i+1][0]}" data-cid="${esc(c.id)}" type="button" aria-label="Avançar para ${CP_ETAPAS[i+1][1]}">›</button>`:''}</div>${m?`<span class="av" title="${esc(m.nome)}">${esc(iniciais(m.nome))}</span>`:''}</div></div>
  </div>`;
}
function cpResultado(){
  const G=(S.config.captacaoGasto||{})[CP.mes]||{},doMes=S.contatos.filter(c=>cpMes(c.criadoEm)===CP.mes);
  const linhas=CP_ORIGENS.concat('').map(o=>{const l=doMes.filter(c=>o?c.origem===o:!CP_ORIGENS.includes(c.origem||''));return{o:o||'Não informado',k:o,n:l.length,f:l.filter(c=>ultEtapa(c)==='fechado').length,g:Number(G[o])||0,ad:/anúncio/.test(o)};}).filter(x=>x.n||x.ad);
  const d=new Date(),meses=[0,1,2,3,4,5].map(i=>{const x=new Date(d.getFullYear(),d.getMonth()-i,1);return x.getFullYear()+'-'+pad(x.getMonth()+1);});
  return `<div class="sec cpres"><h2>De onde vieram os contatos <select class="input" id="cpMes" aria-label="Mês">${meses.map(m=>`<option value="${m}" ${m===CP.mes?'selected':''}>${MES[+m.slice(5)-1]}/${m.slice(0,4)}</option>`).join('')}</select></h2>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Origem</th><th>Contatos</th><th>Contratos</th><th>Gasto (R$)</th><th>Custo por contrato</th></tr></thead><tbody>
    ${linhas.map(x=>`<tr><td>${esc(x.o)}</td><td>${x.n}</td><td>${x.f}</td><td>${x.ad?`<input class="input cpg" type="number" min="0" step="any" inputmode="decimal" data-cpg="${esc(x.k)}" value="${x.g||''}" aria-label="Gasto em ${esc(x.o)}">`:'–'}</td><td>${x.ad&&x.g?(x.f?brl(x.g/x.f):'sem contrato'):'–'}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">Conta os contatos que chegaram no mês e quantos deles já assinaram. Digite o gasto que aparece no Google Ads e no Instagram.</p></div>`;
}
const cpPagina=a=>new URL(a,location.href.split('#')[0].split('?')[0]).href;
VIEWS.captacao={t:'Captação',
  tools(){return `<div class="tools"><div class="seg" id="cpSeg"><button data-a="" type="button">Todos</button><button data-a="Previdenciário" type="button">Prev.</button><button data-a="Criminal" type="button">Criminal</button></div><button class="btn" id="cpPerd" type="button"></button><button class="btn pri push" data-new="contatos" type="button">+ Novo contato</button></div>`;},
  bind(){$('#cpSeg').onclick=e=>{const b=e.target.closest('button');if(b){CP.area=b.dataset.a;body_();}};$('#cpPerd').onclick=()=>{CP.perdidos=!CP.perdidos;body_();};},
  body(){
    document.querySelectorAll('#cpSeg button').forEach(x=>x.classList.toggle('on',x.dataset.a===CP.area));
    const l=S.contatos.filter(c=>!CP.area||c.area===CP.area),perd=l.filter(c=>ultEtapa(c)==='perdido');
    $('#cpPerd').textContent=CP.perdidos?'Voltar ao funil':`Não seguiram (${perd.length})`;
    const links=`<div class="sec"><h2>Páginas para divulgar</h2><div class="cplinks">${[['previdenciario.html','Previdenciário'],['criminal.html','Criminal']].map(([a,t])=>`<div class="cplk"><b>${t}</b><a href="${esc(cpPagina(a))}" target="_blank" rel="noopener">Abrir página</a><button class="btn sm" type="button" data-cpurl="${esc(cpPagina(a)+'?o=ig')}">Link do Instagram</button><button class="btn sm" type="button" data-cpurl="${esc(cpPagina(a)+'?o=gads')}">Link do anúncio Google</button></div>`).join('')}</div><p class="hint">Use o link certo em cada lugar: é ele que mostra de onde veio cada contato.</p></div>`;
    if(CP.perdidos)return perd.length?`<div class="grid2">${perd.map(cpCartao).join('')}</div>`:vazio('Ninguém por aqui','Contatos marcados como "Não seguiu" aparecem nesta lista.');
    if(!S.contatos.length)return vazio('Nenhum contato ainda','Os contatos das páginas entram sozinhos. Os que chegam pelo WhatsApp ou por indicação você anota aqui.','contatos','+ Anotar contato')+links;
    const mes=hojeStr().slice(0,7),ab=l.filter(c=>!['fechado','perdido'].includes(ultEtapa(c))),novos=l.filter(c=>ultEtapa(c)==='novo');
    const st=(n,t,cl)=>`<div class="stat ${n?cl:''}"><b>${n}</b><span>${t}</span></div>`;
    return `<div class="stats">${st(novos.length,'Sem resposta','alert')}${st(ab.length,'Em atendimento','')}${st(l.filter(c=>ultEtapa(c)==='fechado'&&cpMes(c.fechadoEm||c.etapaEm)===mes).length,'Contratos no mês','good')}</div>
      <div class="boardwrap"><div class="board cpboard">${CP_ETAPAS.map(([k,nome])=>{
        const cs=l.filter(c=>ultEtapa(c)===k).sort((a,b)=>k==='fechado'?String(b.fechadoEm||'').localeCompare(a.fechadoEm||''):(!!b.urgente-!!a.urgente)||String(a.criadoEm).localeCompare(b.criadoEm));
        const ver=k==='fechado'?cs.slice(0,15):cs;
        return `<div class="col"><div class="colh"><b>${nome}</b><span class="n">${cs.length}</span></div>${ver.map(cpCartao).join('')}</div>`;}).join('')}</div></div>
      ${ehGestor()?cpResultado():''}${links}`;
  },
  after(){
    const s=$('#cpMes');if(s)s.onchange=()=>{CP.mes=s.value;body_();};
    document.querySelectorAll('[data-cpg]').forEach(i=>i.onchange=()=>{const g={...(S.config.captacaoGasto||{})};g[CP.mes]={...(g[CP.mes]||{}),[i.dataset.cpg]:Number(i.value)||0};salvarConfig({...S.config,captacaoGasto:g});});
  }};

/* número de contatos sem resposta no menu */
{const b0=body_;body_=function(){b0();const e=$('#badgeCapt'),n=S.contatos.filter(c=>ultEtapa(c)==='novo').length;if(e){e.hidden=!n;e.textContent=n;}};}

function cpVirarCliente(id){
  const c=byId('contatos',id);if(!c)return;
  const ligar=async cid=>{const a=byId('contatos',id);if(a)await atualizar('contatos',id,{clienteId:cid,etapa:'fechado',...cpMarcas(a,'fechado')});};
  const ja=c.telefone&&S.clientes.find(x=>digits(x.telefone).replace(/^55(?=\d{10,11}$)/,'')===c.telefone);
  if(ja){ligar(ja.id);toast(`${ja.nome} já estava em Clientes com este telefone. O contato foi ligado a esse cadastro.`,5000);return;}
  if(SH)closeForm();
  openForm('clientes',null,{nome:c.nome||'',telefone:c.telefone||'',cidade:c.cidade||'',area:['Previdenciário','Criminal','Trabalhista'].includes(c.area)?c.area:'',obs:c.assunto?'Assunto do primeiro contato: '+c.assunto:''},
    async cid=>{await ligar(cid);toast('Cliente cadastrado. Agora gere a procuração e o contrato em Documentos.',5000);});
}
document.addEventListener('click',async e=>{
  if(e.target.closest('[data-cplink]')){e.stopPropagation();return;}
  const t=e.target.closest('[data-cpmv],[data-cpcliente],[data-cpver],[data-cpcopia],[data-cpwa],[data-cpurl]');if(!t)return;
  e.preventDefault();e.stopPropagation();const d=t.dataset;
  if(d.cpurl)return copiar(d.cpurl);
  if(d.cpver)return openForm('clientes',d.cpver);
  if(d.cpcliente)return cpVirarCliente(d.cpcliente);
  if('cpcopia' in d)return copiar(CP.msgs[d.cpcopia][1]);
  if('cpwa' in d){const f=foneWa(($('#f_telefone')||{}).value||'');if(!f)return toast('Preencha o WhatsApp do contato.');window.open(`https://wa.me/${f}?text=${encodeURIComponent(CP.msgs[d.cpwa][1])}`,'_blank','noopener');return;}
  const c=byId('contatos',d.cid);if(!c)return;t.disabled=true;
  await atualizar('contatos',c.id,{etapa:d.cpmv,...cpMarcas(c,d.cpmv)});
},true);

/* Assistente: quem está esperando resposta e retornos do dia */
if(typeof itensOrganizacao==='function'){
  const _it=itensOrganizacao;
  itensOrganizacao=function(){const it=_it(),ir={rot:'Abrir Captação',ir:()=>go('captacao')};
    const ex=l=>l.slice(0,5).map(c=>({edit:'contatos',id:c.id,label:[c.nome,c.assunto].filter(Boolean).join(' · ')}));
    const nv=S.contatos.filter(c=>ultEtapa(c)==='novo'),rt=S.contatos.filter(c=>c.retorno&&!['novo','fechado','perdido'].includes(ultEtapa(c))&&diffDias(c.retorno)<=0);
    if(rt.length)it.unshift({grupo:'hoje',st:'warn',t:'Retornos combinados para hoje',d:`${plural(rt.length,'contato espera','contatos esperam')} o retorno do escritório.`,ex:ex(rt),acao:ir});
    if(nv.length)it.unshift({grupo:'hoje',st:nv.some(c=>c.urgente)?'bad':'warn',t:'Contatos novos sem resposta',d:`${plural(nv.length,'pessoa procurou','pessoas procuraram')} o escritório e ainda ${nv.length===1?'espera':'esperam'} resposta.`,ex:ex(nv),acao:ir});
    return it;};
}

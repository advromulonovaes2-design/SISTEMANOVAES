'use strict';
/* =====================================================================
   Jurisprudência: busca uma tese no TJPA na hora e mostra quantas vezes
   cada desembargador a aceitou ou rejeitou. Nada fica gravado no banco.
   ===================================================================== */
const JU={tese:'',classe:'habeas corpus criminal',anos:'1',rel:'',ver:30,itens:[],lidos:0,total:0,limite:false,pag:0,ocupado:false,msg:'',erro:false,feita:null,vez:0};
const JU_CLASSES=[['habeas corpus criminal','Habeas corpus'],['apelação criminal','Apelação criminal'],['recurso em sentido estrito','Recurso em sentido estrito'],['agravo de execução penal','Agravo em execução'],['revisão criminal','Revisão criminal']];
const JU_TESES=['Excesso de prazo','Busca pessoal','Prisão domiciliar','Violação de domicílio','Tráfico privilegiado','Reconhecimento fotográfico','Contemporaneidade','Cadeia de custódia','Trancamento da ação penal','Desclassificação'];
const JU_D={ac:['Aceita','ok'],pa:['Aceita em parte','ok2'],rj:['Rejeitada','no'],ne:['Não examinada','mute'],du:['A conferir','du']};
const JU_MIN=10,JU_PAGS=3;
const juPct=p=>Math.round(p*100)+'%';
function juConta(l){const c={ac:0,pa:0,rj:0,ne:0,du:0};l.forEach(x=>c[x.tese]++);const s=c.ac+c.pa,n=s+c.rj;return{...c,s,n,p:n?s/n:null};}
function juDesde(){const d=new Date();d.setFullYear(d.getFullYear()-Number(JU.anos));return ymd(new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())));}
const juErro=e=>e==='sem_permissao'?'Seu login não tem permissão para esta busca.':e==='tese_vazia'?'Escreva a tese que quer pesquisar.':e==='tjpa_recusou'?'O TJPA recusou a consulta agora. Tente mais tarde ou pesquise direto no portal.':e==='tjpa_fora'?'O portal do TJPA não respondeu a tempo. Tente de novo em alguns minutos.':'Não foi possível buscar. Confira a internet e tente de novo.';

async function juBuscar(mais){
  if(JU.ocupado)return;
  const campo=$('#juTese');if(campo&&!mais)JU.tese=campo.value.trim();
  if(!JU.tese){toast('Escreva a tese que quer pesquisar.');return;}
  if(!mais){Object.assign(JU,{itens:[],lidos:0,total:0,limite:false,pag:0,rel:'',ver:30,feita:{tese:JU.tese,classe:JU.classe,anos:JU.anos,de:juDesde()}});}
  const vez=++JU.vez,f=JU.feita,ate=JU.pag+(mais?1:JU_PAGS),ids=new Set(JU.itens.map(x=>x.id));
  JU.ocupado=true;JU.erro=false;JU.msg='Buscando no TJPA. A primeira parte leva cerca de 20 segundos…';juPintar();
  while(JU.pag<ate){
    let res=null;
    try{const{data,error}=await sb.functions.invoke('jurisprudencia',{body:{tese:f.tese,classe:f.classe,de:f.de,pagina:JU.pag}});
      if(error){try{res=await error.context.json();}catch(_){res={erro:'rede'};}}else res=data;}catch(_){res={erro:'rede'};}
    if(vez!==JU.vez)return;
    if(!res||!res.ok){JU.erro=true;JU.msg=juErro(res&&res.erro)+(JU.itens.length?' O que já chegou continua abaixo.':'');break;}
    JU.pag++;JU.lidos+=res.lidos;JU.total=res.total;JU.limite=res.limite;
    res.itens.forEach(x=>{if(!ids.has(x.id)){ids.add(x.id);JU.itens.push(x);}});
    if(JU.pag>=res.paginas||!res.lidos)break;
    if(JU.pag<ate){JU.msg=`${JU.lidos} acórdãos lidos. Buscando mais…`;juPintar();}
  }
  JU.ocupado=false;if(!JU.erro)JU.msg='';juPintar();
}
function juPintar(){if(cur!=='jurisprudencia')return;body_();const b=$('#juIr');if(b){b.disabled=JU.ocupado;b.textContent=JU.ocupado?'Buscando…':'Buscar no TJPA';}}
function juBarra(c,n){return `<div class="jubar" role="img" aria-label="${esc(Object.keys(JU_D).filter(k=>c[k]).map(k=>JU_D[k][0]+': '+c[k]).join(', '))}">${Object.keys(JU_D).filter(k=>c[k]).map(k=>`<i class="ju-${JU_D[k][1]}" style="width:${c[k]/n*100}%">${c[k]}</i>`).join('')}</div>`;}
function juCita(x){return `(TJPA, ${x.classe} nº ${x.proc}, Acórdão nº ${x.id}, Rel. ${x.rel}, ${x.org}, julgado em ${fmtD(x.jul)})`;}
function juFora(){return `<div class="grouph">Outros tribunais</div><p class="hint">TRT8, TRF1, STJ e STF ainda não entram na conta. Abra o portal e pesquise lá; no do TRT8, o Falcão traz também as sentenças do primeiro grau.</p>
  <div class="acts"><button class="btn sm" type="button" data-jucp="${esc(JU.tese)}">Copiar tese</button><a class="btn sm" href="https://jurisprudencia.jt.jus.br/jurisprudencia-nacional/" target="_blank" rel="noopener">TRT8 (Falcão)</a><a class="btn sm" href="https://www2.cjf.jus.br/jurisprudencia/trf1/index.xhtml" target="_blank" rel="noopener">TRF1</a><a class="btn sm" href="https://scon.stj.jus.br/SCON/" target="_blank" rel="noopener">STJ</a><a class="btn sm" href="https://jurisprudencia.stf.jus.br/pages/search" target="_blank" rel="noopener">STF</a></div>`;}

VIEWS.jurisprudencia={t:'Jurisprudência',
  tools(){
    return `<form class="tools" id="juForm"><input class="input grow" id="juTese" type="search" maxlength="120" placeholder="Digite a tese. Ex.: excesso de prazo" aria-label="Tese" value="${esc(JU.tese)}">
      <select class="input" id="juClasse" aria-label="Tipo de processo">${JU_CLASSES.map(([v,l])=>`<option value="${esc(v)}" ${v===JU.classe?'selected':''}>${l}</option>`).join('')}</select>
      <select class="input" id="juAnos" aria-label="Período">${[['1','Último ano'],['2','Últimos 2 anos'],['5','Últimos 5 anos']].map(([v,l])=>`<option value="${v}" ${v===JU.anos?'selected':''}>${l}</option>`).join('')}</select>
      <button class="btn pri" id="juIr" type="submit" ${JU.ocupado?'disabled':''}>${JU.ocupado?'Buscando…':'Buscar no TJPA'}</button></form>
      <div class="juchips">${JU_TESES.map(t=>`<button class="btn sm" type="button" data-jut="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;},
  bind(){
    $('#juForm').onsubmit=e=>{e.preventDefault();juBuscar();};
    $('#juClasse').onchange=e=>{JU.classe=e.target.value;};$('#juAnos').onchange=e=>{JU.anos=e.target.value;};
    document.querySelectorAll('[data-jut]').forEach(b=>b.onclick=()=>{if(JU.ocupado)return;$('#juTese').value=b.dataset.jut;juBuscar();});},
  body(){
    const f=JU.feita,st=JU.msg?`<p class="${JU.erro?'banner':'loading'}" role="status">${esc(JU.msg)}</p>`:'';
    if(!f)return `<div class="empty"><b>Veja como cada desembargador decide a sua tese</b><p>Digite a tese ou toque numa das sugestões. O sistema lê os acórdãos no portal do TJPA e conta quantas vezes ela foi aceita.</p></div>${juFora()}`;
    if(!JU.itens.length)return st||`<div class="empty"><b>Nenhum acórdão com esta tese</b><p>Tente menos palavras, outro tipo de processo ou um período maior.</p></div>${juFora()}`;
    const c=juConta(JU.itens),cl=(JU_CLASSES.find(x=>x[0]===f.classe)||[])[1];
    const g=new Map();JU.itens.forEach(x=>{const k=x.rel.toUpperCase();g.has(k)||g.set(k,[]);g.get(k).push(x);});
    const R=[...g].map(([k,l])=>({k,l,c:juConta(l)})).sort((a,b)=>(b.c.n>=JU_MIN)-(a.c.n>=JU_MIN)||(b.c.p??-1)-(a.c.p??-1)||b.c.n-a.c.n);
    const L=JU.itens.filter(x=>!JU.rel||x.rel.toUpperCase()===JU.rel).sort((a,b)=>'ac pa du rj ne'.indexOf(a.tese)-'ac pa du rj ne'.indexOf(b.tese)||b.jul.localeCompare(a.jul));
    return `${st}<h2 class="juh">${esc(f.tese)}</h2>
      <p>${c.n?`Aceita em <b>${c.s} de ${c.n}</b> decisões${c.n>=JU_MIN?` (<b>${juPct(c.p)}</b>)`:''}.`:'Nenhuma decisão clara sobre a tese.'} ${c.du?`A conferir: ${c.du}. `:''}<span class="muted">${esc(cl)}, desde ${fmtD(f.de)}. Lidos os ${JU.lidos} acórdãos mais relevantes de ${JU.limite?'mais de ':''}${JU.total.toLocaleString('pt-BR')}.</span></p>
      <div class="juleg">${Object.values(JU_D).map(([t,k])=>`<span><i class="ju-${k}"></i>${t}</span>`).join('')}</div>
      <div class="list">${R.map(({k,l,c})=>`<button class="jurel${JU.rel===k?' on':''}" type="button" data-jurel="${esc(k)}" aria-pressed="${JU.rel===k}"><span class="nm">${esc(l[0].rel)}</span><span class="pc"><b>${!c.n?'–':c.n>=JU_MIN?juPct(c.p):c.s+' de '+c.n}</b><small>${!c.n?'sem decisão clara':c.n>=JU_MIN?`${c.s} de ${c.n} aceitas`:'amostra pequena'}</small></span>${juBarra(c,l.length)}</button>`).join('')}</div>
      ${!JU.ocupado&&JU.pag<5&&JU.lidos<JU.total?`<div class="acts"><button class="btn" type="button" data-jumais="1">Ler mais 100 acórdãos</button></div>`:''}
      <p class="hint">Contagem automática, a partir do resultado e da tese que o próprio TJPA registra. Se o recurso foi negado, a tese conta como rejeitada. Em recurso do Ministério Público, a conta se inverte. Confira o inteiro teor antes de citar: o percentual mostra o passado e não garante o próximo julgamento.</p>
      <div class="grouph">${JU.rel?`Acórdãos de ${esc(g.get(JU.rel)?.[0].rel||'')}`:'Acórdãos'} (${L.length})${JU.rel?' <button class="lnk" type="button" data-jurel="">Ver todos</button>':''}</div>
      <div class="list">${L.slice(0,JU.ver).map(x=>`<article class="juac"><div><span class="juchip ju-${JU_D[x.tese][1]}">${JU_D[x.tese][0]}</span> <span class="mono">${esc(x.proc)}</span></div>
        <div class="hint">${esc([x.rel,x.org,fmtD(x.jul),x.assunto].filter(Boolean).join(' · '))}</div>
        ${x.resumo?`<p>${esc(x.resumo)}</p>`:''}<div class="hint">${x.etiqueta?'No TJPA: '+esc(x.etiqueta):'O TJPA não informou o resultado'}${x.conflito?'. O resultado registrado e a ementa não batem':''}${x.quem==='mp'?'. Recurso do Ministério Público':''}</div>
        <button class="btn sm" type="button" data-jucp="${esc(juCita(x))}">Copiar referência</button></article>`).join('')}</div>
      ${L.length>JU.ver?'<div class="acts"><button class="btn" type="button" data-juver="1">Mostrar mais</button></div>':''}${juFora()}`;}
};
document.addEventListener('click',e=>{
  if(cur!=='jurisprudencia')return;const t=e.target.closest('[data-jucp],[data-jurel],[data-jumais],[data-juver]');if(!t)return;const d=t.dataset;
  if('jucp' in d)copiar(d.jucp||($('#juTese')||{}).value||'');
  else if('jurel' in d){JU.rel=JU.rel===d.jurel?'':d.jurel;JU.ver=30;body_();}
  else if('jumais' in d)juBuscar(true);
  else{JU.ver+=30;body_();}
});

'use strict';
/* Páginas públicas: envia o contato para a aba Captação do sistema e abre o WhatsApp do escritório. */
(function(){
  const $=s=>document.querySelector(s),dig=s=>String(s||'').replace(/\D/g,'');
  const FONE='5591981102819',AREA=document.body.dataset.area,C=window.CONFIG||{};
  /* de onde a pessoa veio: ?o=ig, igads, gads, gbp (ou utm/gclid) e, se não houver, o site anterior */
  const q=new URLSearchParams(location.search),ref=document.referrer;
  const NOMES={ig:'Instagram',igads:'Instagram (anúncio)',gads:'Google (anúncio)',gbp:'Google (busca)'};
  const origem=NOMES[q.get('o')]||(q.has('gclid')||q.has('gbraid')||q.has('wbraid')?'Google (anúncio)':/instagram\./.test(ref)?'Instagram':/google\./.test(ref)?'Google (busca)':'Página do escritório');
  const zap=t=>`https://wa.me/${FONE}?text=${encodeURIComponent(t)}`;
  document.querySelectorAll('[data-zap]').forEach(a=>{a.href=zap(`Olá! Vim pela página de ${AREA==='Criminal'?'direito criminal':'direito previdenciário'} (${origem}) e quero falar com o escritório.`);a.target='_blank';a.rel='noopener';});
  const f=$('#contato'),tel=$('#telefone'),msg=$('#msg'),b=$('#enviar');
  const mascara=v=>{const d=dig(v).replace(/^55(?=\d{10,11}$)/,'').slice(0,11);if(d.length<3)return d;const c=d.length>10?7:6;return`(${d.slice(0,2)}) ${d.slice(2,c)}${d.length>c?'-'+d.slice(c):''}`;};
  tel.addEventListener('input',()=>{tel.value=mascara(tel.value);tel.removeAttribute('aria-invalid');});
  const erro=(t,campo)=>{msg.textContent=t;msg.hidden=false;if(campo){campo.setAttribute('aria-invalid','true');campo.focus();}};
  f.addEventListener('submit',async e=>{
    e.preventDefault();msg.hidden=true;
    const nome=$('#nome').value.trim(),urg=$('#urgente');
    if(nome.length<2)return erro('Escreva o seu nome.',$('#nome'));
    if(![10,11].includes(dig(tel.value).length))return erro('Escreva o WhatsApp com DDD.',tel);
    if(!$('#aceite').checked)return erro('Marque a autorização para enviar.',$('#aceite'));
    const dados={nome,telefone:dig(tel.value),area:AREA,assunto:$('#assunto').value,cidade:$('#cidade').value.trim(),origem,campanha:q.get('utm_campaign')||'',urgente:String(!!(urg&&urg.checked)),aceite:'true',empresa:$('#empresa').value};
    b.disabled=true;b.textContent='Enviando…';
    let r={ok:false};
    if(!C.SUPABASE_URL)r={ok:true,teste:true};
    else try{
      const x=await fetch(C.SUPABASE_URL+'/rest/v1/rpc/contato_enviar',{method:'POST',headers:{'Content-Type':'application/json',apikey:C.SUPABASE_ANON_KEY},body:JSON.stringify({p_dados:dados})});
      r=x.ok?await x.json():{ok:false};}catch(_){}
    b.disabled=false;b.textContent='Enviar contato';
    if(!r.ok){
      if(r.erro==='telefone')return erro('Confira o WhatsApp com DDD.',tel);
      return erro('Não foi possível enviar agora. Fale com o escritório pelo WhatsApp: (91) 98110-2819.');}
    const d=document.createElement('div');d.className='feito';d.setAttribute('role','status');d.tabIndex=-1;
    const h=document.createElement('h3');h.textContent=r.teste?'Assim fica depois do envio':'Contato recebido';
    const p=document.createElement('p');p.textContent=r.teste?'Esta é uma prévia: nada foi enviado ao escritório.':'O escritório vai responder no WhatsApp que você informou. Se preferir, comece a conversa agora.';
    const a=document.createElement('a');a.className='btn tinta';a.textContent='Abrir o WhatsApp';a.target='_blank';a.rel='noopener';
    a.href=zap(`Olá! Sou ${nome}. Preenchi o contato na página sobre: ${dados.assunto}.`);
    d.append(h,p,a);f.replaceWith(d);d.focus();
  });
})();

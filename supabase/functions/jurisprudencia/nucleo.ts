// Lê uma página da pesquisa pública de jurisprudência do TJPA e devolve só o que a tela usa.
const API = "https://jurisprudencia.tjpa.jus.br/bff/api/decisoes/buscar";
type R = Record<string, any>;
export const semAcento = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const PARAR = new Set("A O E DE DA DO DAS DOS EM NO NA POR PARA COM SEM UM UMA AO AS OS OU TESE".split(" "));
export const palavras = (q: string) => semAcento(q).replace(/[^A-Z0-9 ]/g, " ").split(" ").filter((w) => w && !PARAR.has(w)).map((w) => w.length > 6 ? w.slice(0, Math.max(5, w.length - 2)) : w);
const tem = (t: string, ps: string[]) => ps.every((p) => t.includes(p));
const nome = (s: string) => String(s || "").replace(/^Desembargador[a]?\s+/i, "").replace(/ - JUI[ZA]+.*$/i, "").trim().toLowerCase()
  .replace(/(^|[\s'-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Dos|Das|E) /g, (m) => m.toLowerCase());

// etiqueta do processo no TJPA -> fav, par, neg, nc, pre
export function etiqueta(l: unknown): string {
  const t = semAcento(l);
  if (!t || t === "NULL") return "";
  if (/NAO[- ]CONHECID/.test(t)) return "nc";
  if (/PREJUDICAD|EXTINT|HOMOLOGAD/.test(t)) return "pre";
  if (/DENEGAD|NAO[- ](PROVID|ACOLHID|CONCEDID)|DESPROVID|IMPROVID|REJEITAD/.test(t)) return "neg";
  if (/(PROVID|CONCEDID|ACOLHID)\w* (EM PARTE|PARCIAL)|PARCIALMENTE (PROVID|CONCED|ACOLH)|EM PARTE (PROVID|CONCED)/.test(t)) return "par";
  return /CONCEDID|PROVID|ACOLHID/.test(t) ? "fav" : "";
}
const lado = (x: string) => x === "fav" || x === "par" ? "sim" : x;
// quem recorreu: em habeas corpus é sempre a defesa; nos recursos, procura no texto
function recorrente(classe: string, texto: string, ementa: string): string {
  if (/HABEAS CORPUS/.test(classe)) return "defesa";
  const c = semAcento(texto).slice(0, 1500), e = semAcento(ementa);
  const mp = /(APELANTE|RECORRENTE|AGRAVANTE)S?:? ?(O )?(MINISTERIO PUBLICO|JUSTICA PUBLICA|PROMOTOR)/.test(c) || /RECURSO MINISTERIAL|INTERPOST[AO] PELO MINISTERIO PUBLICO/.test(e);
  const df = /(APELADO|RECORRIDO|AGRAVADO)S?:? ?(O |A )?(MINISTERIO PUBLICO|JUSTICA PUBLICA)/.test(c) || /RECURSO DEFENSIVO|APELO DEFENSIVO|INTERPOST[AO] PEL[AO] (DEFESA|REU|ACUSAD)/.test(e);
  return mp && !df ? "mp" : df && !mp ? "defesa" : "";
}
export function resume(x: R, ps: string[]): R {
  const classe = semAcento(x.classe?.nome), em = semAcento(x.ementatextopuro || x.textopuro);
  const a = etiqueta(x.sentidodecisao), b = etiqueta(x.sentido), quem = recorrente(classe, x.textopuro || "", x.ementatextopuro || "");
  let r = a || b;
  const conflito = !!(a && b && lado(a) !== lado(b)) || (/CONHECID[OA] E DESPROVID|RECURSO DESPROVID|ORDEM DENEGADA/.test(em.slice(0, 1500)) && lado(r) === "sim");
  if (quem === "mp" && r) r = ({ fav: "neg", par: "neg", neg: "fav", nc: "fav", pre: "pre" } as R)[r];
  // a tese pesquisada é o centro da decisão, ou só aparece no texto?
  const central = tem(semAcento([x.materia, x.temaPrincipal, x.questaoJuridica, x.teseAdotada].join(" ")), ps);
  let tese = "du";
  if (!r || conflito || !quem) tese = "du";
  else if (r === "neg") tese = "rj";
  else if (r === "nc" || r === "pre") tese = "ne";
  else tese = central ? (r === "par" ? "pa" : "ac") : "du";
  return {
    id: x.id, proc: x.numeroprocesso, rel: nome((x.pessoas || [])[0] || x.orgaojulgador?.nome), org: x.orgaojulgadorcolegiado?.nome || "",
    classe: x.classe?.nome || "", assunto: (x.assuntos || [])[0]?.nome || "", jul: x.datajulgamento || "",
    // tira nome e CPF de parte que o tribunal às vezes põe na etiqueta
    etiqueta: x.sentidodecisao ? String(x.sentidodecisao).replace(/\s+(a|de)\s+[^-]{4,90}-\s*CPF.*$/i, "").replace(/ (de|a) #.*$/, "") : "",
    r: r || "", tese, central, quem, conflito, cita: tem(em, ps), resumo: String(x.teseAdotada || x.analiseCompleta || "").slice(0, 600),
  };
}
export async function pesquisa(p: { tese: string; classe?: string; de?: string; ate?: string; pagina?: number; tamanho?: number }) {
  const ps = palavras(p.tese);
  const corpo: R = { query: `"${p.tese.replace(/"/g, " ").trim()}"`, origem: ["tribunal de justiça do estado do pará"], page: p.pagina || 0, size: p.tamanho || 100, sortBy: "relevancia", sortOrder: "desc" };
  if (p.classe) corpo.classe = p.classe;
  if (p.de) corpo.dataJulgamentoInicio = p.de;
  if (p.ate) corpo.dataJulgamentoFim = p.ate;
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "PalhaNovaesAdvocacia/1.0 (consulta sob demanda)" }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(55000) });
  if (!r.ok) throw new Error("tjpa_" + r.status);
  const d = (await r.json()).data || {};
  const l = (d.content || []) as R[];
  return { total: Number(d.totalElements || 0), paginas: Number(d.totalPages || 0), limite: !!d.excedeuLimiteTecnico, lidos: l.length, itens: l.map((x) => resume(x, ps)).filter((x) => x.cita) };
}

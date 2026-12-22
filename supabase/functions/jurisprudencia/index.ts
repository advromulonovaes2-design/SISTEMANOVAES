// Busca de jurisprudência por tese no portal público do TJPA, na hora em que a pessoa pede.
// Só responde a quem está logado e liberado no sistema. Não grava nada no banco.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { palavras, pesquisa } from "./nucleo.ts";

const CLASSES = ["habeas corpus criminal", "apelação criminal", "recurso em sentido estrito", "agravo de execução penal", "revisão criminal"];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const dia = (s: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : undefined;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") || "";
  const chave = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!auth.startsWith("Bearer ")) return json({ erro: "sem_permissao" }, 401);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, chave, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ok, error } = await sb.rpc("autorizado");
  if (error || ok !== true) return json({ erro: "sem_permissao" }, 403);

  const b = await req.json().catch(() => ({}));
  const tese = String(b.tese || "").trim().slice(0, 120);
  if (!palavras(tese).length) return json({ erro: "tese_vazia" }, 400);
  if (!CLASSES.includes(b.classe)) return json({ erro: "classe_invalida" }, 400);
  const pagina = Math.min(4, Math.max(0, Math.trunc(Number(b.pagina) || 0)));
  try {
    return json({ ok: true, ...(await pesquisa({ tese, classe: b.classe, de: dia(b.de), ate: dia(b.ate), pagina })) });
  } catch (e) {
    const m = String(e);
    return json({ erro: /tjpa_4(01|03|29)/.test(m) ? "tjpa_recusou" : "tjpa_fora" }, 502);
  }
});

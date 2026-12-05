// moa-faktura-fiskalizuj — izdavanje i fiskalizacija izlazne B2B fakture iz Backoffice-a.
//
// Ništa se ne fiskalizuje ovdje: faktura ide u Dinero, koji već fiskalizuje za obje države.
//   Crna Gora (klinika drzava = ME) → Dinero CG API v1   POST {DINERO_CG_URL}/b2b-invoices
//       faktura iz modula fakturisanja, bezgotovinski račun (virman, NONCASH), kupac po PIB-u.
//       Broj fakture je Dinerov (npr. FAK-2026-00012) jer se pod njim prijavljuje CIS-u.
//       Uputstvo: concertpos-main/docs/API_INTEGRACIJA.md, odjeljak A11.
//   Srbija (drzava = RS) → Dinero Srbija fiscal-api    POST {DINERO_RS_URL}/v1/invoices
//       fiskalni račun sa PIB-om kupca (buyerPib), plaćanje „wire". Broj fakture je naš
//       (FAK-2026-0001, RPC dodijeli_broj_fakture), a PFR broj ide u fiskalni blok.
//       Uputstvo: srbija-pos/docs/API_FISKALIZACIJA.md.
//
// Tajne (Supabase → Edge Functions → Secrets) — upisuje ih vlasnik, nikad u kod:
//   DINERO_CG_API_KEY   ključ firme u Dinero CG sa dozvolama „b2b" i „read" (dnr_live_… ili dnr_test_…)
//   DINERO_RS_API_KEY   ključ firme u Dinero Srbija (dfk_…)
//   DINERO_CG_URL       opciono, podrazumijevano https://psqxprqpazfpkqyuijcd.supabase.co/functions/v1/api-v1
//   DINERO_RS_URL       opciono, podrazumijevano https://bqkwrzemlnwlsdyjxqtw.supabase.co/functions/v1/fiscal-api
//
// Zahtjev:  { fakturaId, akcija: "izdaj" | "osvjezi" }
// Odgovor:  { ok: true, faktura } ili { ok: false, greska, nedostaje? }
//   nedostaje = "kljuc" kad tajna nije postavljena (faktura ostaje nacrt i može se izdati kasnije).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-moa-klinika, x-moa-korisnik, x-moa-ime",
};
const CG_URL = Deno.env.get("DINERO_CG_URL") ?? "https://psqxprqpazfpkqyuijcd.supabase.co/functions/v1/api-v1";
const RS_URL = Deno.env.get("DINERO_RS_URL") ?? "https://bqkwrzemlnwlsdyjxqtw.supabase.co/functions/v1/fiscal-api";
const CG_KEY = Deno.env.get("DINERO_CG_API_KEY") ?? "";
const RS_KEY = Deno.env.get("DINERO_RS_API_KEY") ?? "";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

class Greska extends Error {
  constructor(message: string, public nedostaje?: string) { super(message); }
}

interface Stavka {
  rb: number; naziv: string; jedinica: string; kolicina: number; cijena: number;
  popust_pct: number; pdv_stopa: number; osnovica: number; pdv: number; ukupno: number;
}

async function posalji(url: string, init: RequestInit, ms = 45000): Promise<{ status: number; tijelo: any }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const tekst = await res.text();
    let tijelo: any = null;
    try { tijelo = JSON.parse(tekst); } catch { tijelo = { ok: false, error: { message: tekst.slice(0, 300) } }; }
    return { status: res.status, tijelo };
  } catch (e) {
    throw new Greska(e instanceof Error && e.name === "AbortError"
      ? "Fiskalni servis nije odgovorio na vrijeme. Pokušajte ponovo: isti zahtjev neće napraviti drugu fakturu."
      : `Fiskalni servis nije dostupan (${e instanceof Error ? e.message : e}).`);
  } finally {
    clearTimeout(t);
  }
}

const porukaGreske = (t: any) => t?.error?.message || t?.error || t?.message || "Fiskalni servis je odbio zahtjev.";

async function ucitaj(id: string) {
  const { data: f, error } = await db.from("fakture").select("*").eq("id", id).maybeSingle();
  if (error) throw new Greska(error.message);
  if (!f) throw new Greska("Faktura ne postoji.");
  const { data: st, error: e2 } = await db.from("faktura_stavke").select("*").eq("faktura_id", id).order("rb");
  if (e2) throw new Greska(e2.message);
  const { data: k } = await db.from("klinike").select("drzava").eq("id", f.klinika_id).maybeSingle();
  return { f, stavke: (st || []) as Stavka[], drzava: (k?.drzava || "ME") as "ME" | "RS" };
}

async function upisi(id: string, polja: Record<string, unknown>) {
  const { data, error } = await db.from("fakture").update(polja).eq("id", id).select("*").single();
  if (error) throw new Greska(`Odgovor servisa nije upisan: ${error.message}`);
  return data;
}

// ─────────────────────────────── Crna Gora ───────────────────────────────
function cgStanje(inv: any, fiscal: any, testniKljuc: boolean) {
  const fiskalizovana = !!inv?.isFiscalized;
  return {
    fiskal_dokument_id: inv?.id ?? null,
    broj: inv?.number ?? null,
    status: fiskalizovana ? (testniKljuc ? "probna" : "fiskalizovana") : "ceka_fiskalizaciju",
    iic: inv?.iic ?? null,
    fic: inv?.fic ?? null,
    qr_url: inv?.cisVerifyUrl ?? null,
    fiskal_broj: fiscal?.invoiceNumberCis ?? null,
    fiskalizovano_at: fiskalizovana ? (inv?.fiscalizedAt ?? new Date().toISOString()) : null,
    fiskal_greska: fiskalizovana ? null
      : (fiscal?.error ? `Faktura je upisana u Dinero, ali nije fiskalizovana: ${fiscal.error}` : "Faktura je upisana u Dinero i čeka fiskalizaciju."),
  };
}

async function izdajCG(f: any, stavke: Stavka[]) {
  if (!CG_KEY) throw new Greska("Nedostaje API ključ za Dinero CG (tajna DINERO_CG_API_KEY). Faktura je sačuvana kao nacrt.", "kljuc");
  const kupac = f.kupac || {};
  const tijelo = {
    externalId: `moa-faktura-${f.id}`,
    client: {
      pib: kupac.pib || null, name: kupac.naziv, address: kupac.adresa || null, city: kupac.grad || null,
      country: kupac.drzava || "ME", email: kupac.email || null, type: "company",
    },
    items: stavke.map((s) => ({
      description: s.naziv, unit: s.jedinica || "kom", quantity: Number(s.kolicina),
      unitPrice: Number(s.cijena), discountPercent: Number(s.popust_pct) || 0, vatRate: Number(s.pdv_stopa),
    })),
    issueDate: f.datum_izdavanja,
    deliveryDate: f.datum_prometa || f.datum_izdavanja,
    dueDate: f.rok_placanja || null,
    paymentMethod: f.nacin_placanja,
    vatExemption: stavke.some((s) => Number(s.pdv_stopa) === 0) ? (f.pdv_oslobodjenje || null) : null,
    notes: f.napomena || null,
    meta: { izvor: "moa-backoffice", fakturaId: f.id },
    fiscalize: true,
  };
  const { status, tijelo: odg } = await posalji(`${CG_URL}/b2b-invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Api-Key": CG_KEY },
    body: JSON.stringify(tijelo),
  });
  if (!odg?.ok) {
    await upisi(f.id, { fiskal_greska: porukaGreske(odg), fiskal_servis: "dinero_cg" });
    throw new Greska(`Dinero CG (${status}): ${porukaGreske(odg)}`);
  }
  const inv = odg.invoice || {};
  const t = inv.totals || {};
  return await upisi(f.id, {
    ...cgStanje(inv, odg.fiscal, CG_KEY.startsWith("dnr_test_")),
    fiskal_servis: "dinero_cg",
    // Iznosi kako ih je Dinero obračunao i prijavio (isto pravilo zaokruživanja kao naš obračun).
    ...(t.total != null ? {
      iznos_bez_popusta: t.subtotal, popust: t.discount, osnovica: t.totalWithoutVAT, pdv: t.totalVAT, ukupno: t.total,
    } : {}),
    fiskal_odgovor: { servis: "dinero_cg", invoice: inv, fiscal: odg.fiscal ?? null, idempotent: !!odg.idempotent },
  });
}

async function osvjeziCG(f: any) {
  if (!CG_KEY) throw new Greska("Nedostaje API ključ za Dinero CG (tajna DINERO_CG_API_KEY).", "kljuc");
  if (!f.fiskal_dokument_id) throw new Greska("Faktura još nije poslata u Dinero.");
  const { status, tijelo: odg } = await posalji(`${CG_URL}/b2b-invoices/${f.fiskal_dokument_id}`, {
    headers: { "X-Api-Key": CG_KEY },
  }, 20000);
  if (!odg?.ok) throw new Greska(`Dinero CG (${status}): ${porukaGreske(odg)}`);
  const stanje = cgStanje(odg.invoice, null, CG_KEY.startsWith("dnr_test_"));
  return await upisi(f.id, {
    ...stanje,
    broj: stanje.broj || f.broj,
    fiskal_broj: f.fiskal_broj,
    fiskal_greska: stanje.status === "ceka_fiskalizaciju" ? "Faktura još nije fiskalizovana u Dinero aplikaciji." : null,
  });
}

// ─────────────────────────────── Srbija ───────────────────────────────
// fiscal-api prima cijene SA PDV-om i popust samo na cijeli račun, pa se popust stavke
// uračunava u jediničnu cijenu (bruto po komadu poslije popusta).
function rsStavke(stavke: Stavka[]) {
  return stavke.map((s) => {
    const kol = Number(s.kolicina);
    return {
      name: s.naziv.slice(0, 100), quantity: kol, unit: s.jedinica || "kom",
      unitPrice: r2(Number(s.ukupno) / kol), vatRate: Number(s.pdv_stopa),
    };
  });
}

function rsStanje(odg: any) {
  const kind = odg?.kind;
  return {
    fiskal_dokument_id: odg?.id ?? null,
    status: kind === "fiscal" ? "fiskalizovana" : kind === "test" ? "probna" : "ceka_fiskalizaciju",
    fiskal_broj: odg?.invoiceNumber || odg?.offlineNumber || null,
    qr_url: odg?.verificationUrl ?? null,
    fiskalizovano_at: kind === "fiscal" ? (odg?.sdcDateTime ?? new Date().toISOString()) : null,
    fiskal_greska: kind === "offline" ? "Fiskalni servis nije odgovorio; račun je izdat offline i biće prijavljen naknadno." : null,
    fiskal_odgovor: {
      servis: "dinero_rs", kind, invoiceNumber: odg?.invoiceNumber ?? null, invoiceCounter: odg?.invoiceCounter ?? null,
      sdcDateTime: odg?.sdcDateTime ?? null, totalAmount: odg?.totalAmount ?? null, taxItems: odg?.taxItems ?? [],
      journal: odg?.journal ?? null, verificationQRCode: odg?.verificationQRCode ?? null, recovered: !!odg?.recovered,
    },
  };
}

async function izdajRS(f: any, stavke: Stavka[]) {
  if (!RS_KEY) throw new Greska("Nedostaje API ključ za Dinero Srbija (tajna DINERO_RS_API_KEY). Faktura je sačuvana kao nacrt.", "kljuc");
  const { data: broj, error } = await db.rpc("dodijeli_broj_fakture", { p_faktura: f.id });
  if (error) throw new Greska(`Broj fakture nije dodijeljen: ${error.message}`);
  const items = rsStavke(stavke);
  const ukupno = r2(items.reduce((s, i) => s + r2(i.unitPrice * i.quantity), 0));
  const metoda = f.nacin_placanja === "kartica" ? "card" : f.nacin_placanja === "gotovina" ? "cash" : "wire";
  const { status, tijelo: odg } = await posalji(`${RS_URL}/v1/invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": RS_KEY },
    body: JSON.stringify({
      requestId: f.id,
      items,
      payments: [{ method: metoda, amount: ukupno }],
      buyerPib: f.kupac?.pib || null,
      orderId: broj,
      cashier: f.prodavac?.operater || undefined,
      allowOffline: true,
    }),
  });
  if (!odg?.ok) {
    await upisi(f.id, { fiskal_greska: porukaGreske(odg), fiskal_servis: "dinero_rs" });
    throw new Greska(`Dinero Srbija (${status}): ${porukaGreske(odg)}`);
  }
  return await upisi(f.id, { ...rsStanje(odg), fiskal_servis: "dinero_rs" });
}

async function osvjeziRS(f: any) {
  if (!RS_KEY) throw new Greska("Nedostaje API ključ za Dinero Srbija (tajna DINERO_RS_API_KEY).", "kljuc");
  if (!f.fiskal_dokument_id) throw new Greska("Faktura još nije poslata u Dinero Srbija.");
  const { status, tijelo: odg } = await posalji(`${RS_URL}/v1/invoices/${f.fiskal_dokument_id}`, {
    headers: { "x-api-key": RS_KEY },
  }, 20000);
  if (!odg?.ok) throw new Greska(`Dinero Srbija (${status}): ${porukaGreske(odg)}`);
  return await upisi(f.id, rsStanje(odg));
}

// ─────────────────────────────── ulaz ───────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, greska: "Samo POST." }, 405);
  try {
    const { fakturaId, akcija } = await req.json().catch(() => ({}));
    if (typeof fakturaId !== "string" || !/^[0-9a-f-]{36}$/i.test(fakturaId)) throw new Greska("fakturaId: uuid");
    const { f, stavke, drzava } = await ucitaj(fakturaId);

    // Klinika iz zahtjeva mora biti klinika fakture (aplikacija šalje x-moa-klinika uz svaki poziv).
    const klinika = req.headers.get("x-moa-klinika");
    if (klinika && klinika !== f.klinika_id) throw new Greska("Faktura pripada drugoj klinici.");

    if (akcija === "osvjezi") {
      const faktura = drzava === "RS" ? await osvjeziRS(f) : await osvjeziCG(f);
      return json({ ok: true, faktura });
    }
    if (akcija !== "izdaj") throw new Greska("akcija: izdaj | osvjezi");
    if (f.status !== "nacrt") return json({ ok: true, faktura: f });
    if (!stavke.length) throw new Greska("Faktura nema nijednu stavku.");
    if (!f.kupac?.naziv) throw new Greska("Faktura nema kupca.");
    if (!f.kupac?.pib) throw new Greska("Kupac nema PIB. B2B faktura se izdaje samo firmi sa PIB-om.");

    const faktura = drzava === "RS" ? await izdajRS(f, stavke) : await izdajCG(f, stavke);
    return json({ ok: true, faktura });
  } catch (e) {
    const g = e instanceof Greska ? e : new Greska(e instanceof Error ? e.message : String(e));
    // Uvijek 200: supabase.functions.invoke bi inače progutao poruku greške.
    return json({ ok: false, greska: g.message, nedostaje: g.nedostaje ?? null });
  }
});

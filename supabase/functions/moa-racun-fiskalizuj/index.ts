// moa-racun-fiskalizuj — fiskalni račun pri naplati pacijentu (gotovina ili kartica).
//
// Račun ide u Dinero CG API v1 (POST {DINERO_CG_URL}/invoices), koji ga potpiše certifikatom
// firme, pošalje CIS-u i vrati broj računa, IKOF, JIKR, QR link i gotov termalni račun
// (ESC/POS). Certifikat i podaci firme nikad ne stižu do pregledača.
// Uputstvo: concertpos-main/docs/API_INTEGRACIJA.md, odjeljak A5.
//
// Tajne (Supabase → Edge Functions → Secrets) — upisuje ih vlasnik, nikad u kod:
//   DINERO_CG_API_KEY   ključ kase u Dinero CG sa dozvolom „invoices“ (dnr_live_… ili dnr_test_…)
//                       Isti ključ koristi i moa-faktura-fiskalizuj (tamo treba i dozvola „b2b“).
//   DINERO_CG_URL       opciono, podrazumijevano https://psqxprqpazfpkqyuijcd.supabase.co/functions/v1/api-v1
//
// Zahtjev:  { externalId, stavke: [{ naziv, cijena, kolicina, popust }], metoda: "gotovina" | "kartica", sirina?: 58 | 80 }
//   cijena = puna cijena sa PDV-om, bez popusta; popust u procentima (Dinero ga primijeni kao rabat).
// Odgovor:  { ok: true, racun: {...}, escposBase64 } ili { ok: false, greska, nedostaje? }
//   nedostaje = "kljuc" kad tajna nije postavljena.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-moa-klinika, x-moa-korisnik, x-moa-ime",
};
const CG_URL = Deno.env.get("DINERO_CG_URL") ?? "https://psqxprqpazfpkqyuijcd.supabase.co/functions/v1/api-v1";
const CG_KEY = Deno.env.get("DINERO_CG_API_KEY") ?? "";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

class Greska extends Error {
  constructor(message: string, public nedostaje?: string) { super(message); }
}

interface Stavka { naziv: string; cijena: number; kolicina: number; popust?: number }

const porukaGreske = (t: any) => t?.error?.message || t?.error || t?.message || "Fiskalni servis je odbio račun.";

/** Jedan poziv sa rokom; na timeout, 5xx i 429 ponavlja ISTI externalId (Dinero ne pravi drugi račun). */
async function posalji(tijelo: unknown): Promise<{ status: number; odg: any }> {
  let zadnja = "";
  for (let pokusaj = 0; pokusaj < 3; pokusaj++) {
    if (pokusaj > 0) await new Promise((r) => setTimeout(r, 2000));
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 45000);
    try {
      const res = await fetch(`${CG_URL}/invoices`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Api-Key": CG_KEY },
        body: JSON.stringify(tijelo),
        signal: ctrl.signal,
      });
      const tekst = await res.text();
      let odg: any;
      try { odg = JSON.parse(tekst); } catch { odg = { ok: false, error: { message: tekst.slice(0, 300) } }; }
      // IN_PROGRESS: prethodni poziv sa istim id-om se još obrađuje — sačekaj i pitaj ponovo.
      if (res.status === 429 || res.status === 503 || odg?.error?.code === "IN_PROGRESS" || (res.status >= 500 && odg?.error?.code !== "DB_AFTER_FISCALIZE")) {
        zadnja = `Dinero CG (${res.status}): ${porukaGreske(odg)}`;
        continue;
      }
      return { status: res.status, odg };
    } catch (e) {
      zadnja = e instanceof Error && e.name === "AbortError"
        ? "Fiskalni servis nije odgovorio na vrijeme."
        : `Fiskalni servis nije dostupan (${e instanceof Error ? e.message : e}).`;
    } finally {
      clearTimeout(t);
    }
  }
  throw new Greska(`${zadnja} Pokušajte ponovo: isti račun neće biti izdat dvaput.`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, greska: "Samo POST." });
  try {
    if (!CG_KEY) {
      throw new Greska("Nedostaje API ključ za Dinero CG (tajna DINERO_CG_API_KEY u Supabase → Edge Functions → Secrets).", "kljuc");
    }
    const { externalId, stavke, metoda, sirina } = await req.json().catch(() => ({}));
    if (typeof externalId !== "string" || !/^[A-Za-z0-9-]{8,80}$/.test(externalId)) throw new Greska("externalId: 8–80 slova, cifara ili crtica.");
    if (metoda !== "gotovina" && metoda !== "kartica") throw new Greska("metoda: gotovina | kartica");
    if (!Array.isArray(stavke) || stavke.length === 0) throw new Greska("Račun nema nijednu stavku.");
    if (stavke.length > 200) throw new Greska("Račun može imati najviše 200 stavki.");

    const items = (stavke as Stavka[]).map((s, i) => {
      const cijena = Number(s.cijena), kolicina = Number(s.kolicina) || 1, popust = Number(s.popust) || 0;
      if (!s.naziv || !(cijena > 0) || !(kolicina > 0) || popust < 0 || popust > 100) {
        throw new Greska(`Stavka ${i + 1} nema ispravan naziv, cijenu, količinu ili popust.`);
      }
      return { name: String(s.naziv).slice(0, 200), unit: "kom", quantity: kolicina, unitPriceWithVAT: cijena, vatRate: 21, rebatePercent: popust };
    });

    const { status, odg } = await posalji({
      externalId: `moa-racun-${externalId}`,
      items,
      payment: { method: metoda === "kartica" ? "CARD" : "BANKNOTE" },
      receipt: { paperWidth: sirina === 58 ? 58 : 80 },
      meta: { izvor: "moa-naplata", klinika: req.headers.get("x-moa-klinika") },
    });
    if (!odg?.ok) {
      const kod = odg?.error?.code;
      if (kod === "DB_AFTER_FISCALIZE") {
        throw new Greska("Račun je prijavljen poreskoj, ali ga Dinero nije sačuvao. Ne naplaćujte ponovo; javite vlasniku sistema.");
      }
      throw new Greska(`Dinero CG (${status}${kod ? ` ${kod}` : ""}): ${porukaGreske(odg)}`);
    }

    const inv = odg.invoice || {};
    const t = inv.totals || {};
    return json({
      ok: true,
      idempotent: !!odg.idempotent,
      racun: {
        id: inv.id ?? null,
        status: inv.status ?? null,               // fiscalized | pending (offline, naknadna fiskalizacija)
        fiskalizovan: !!inv.fiscalized,
        invoiceNumber: inv.invoiceNumber ?? null,
        iic: inv.iic ?? null,
        fic: inv.fic ?? null,
        qrUrl: inv.receiptQrUrl ?? inv.cisVerifyUrl ?? null,
        totals: { totalWithoutVAT: t.totalWithoutVAT, totalVAT: t.totalVAT, totalPrice: t.totalWithVAT },
        probno: CG_KEY.startsWith("dnr_test_"),
      },
      escposBase64: odg.receipt?.escposBase64 ?? null,
    });
  } catch (e) {
    const g = e instanceof Greska ? e : new Greska(e instanceof Error ? e.message : String(e));
    // Uvijek 200: supabase.functions.invoke bi inače progutao poruku greške.
    return json({ ok: false, greska: g.message, nedostaje: g.nedostaje ?? null });
  }
});

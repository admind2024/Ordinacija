// moa-skeniraj-fakturu — AI čitanje ulazne fakture (slika ili PDF) za Backoffice.
//
// Preslikano iz ConcertPOS funkcije scan-foreign-invoice (Gemini motor, isti prompt
// i pravila za crnogorske fakture), bez GLM motora.
//
// Tajne (Supabase → Edge Functions → Secrets):
//   GEMINI_API_KEY          obavezno
//   GEMINI_MODEL            opciono, podrazumijevano gemini-3.5-flash-lite
//   GEMINI_MODEL_FALLBACK   opciono, podrazumijevano gemini-2.5-flash
//
// Zahtjev:  { files: [{ data: <base64>, mimeType }] }   (više fajlova = strane iste fakture)
// Odgovor:  { success: true, data: {...} } ili { success: false, error }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const GEMINI_MODEL_FALLBACK = Deno.env.get("GEMINI_MODEL_FALLBACK") ?? "gemini-2.5-flash";
const MAX_BODY_BYTES = 25 * 1024 * 1024;

const SYSTEM_PROMPT = `You are a precise invoice OCR assistant for a Montenegrin accounting system (a medical aesthetics clinic).
You read invoices in any language — BOTH domestic Montenegrin invoices AND foreign invoices.
An invoice may be fiscalized OR non-fiscalized (a "DRAFT" / predračun with no QR code) — extract all data regardless.
Return ONLY a JSON object — no prose, no markdown.

JSON SHAPE:
{ "isInvoice": boolean, "sellerName": string|null, "sellerCountry": string|null, "sellerTaxId": string|null,
  "sellerAddress": string|null, "buyerName": string|null, "buyerTaxId": string|null, "invoiceNumber": string|null,
  "invoiceDate": "YYYY-MM-DD"|null, "dueDate": "YYYY-MM-DD"|null, "currency": string|null,
  "totalWithoutVat": number|null, "totalVat": number|null, "totalAmount": number|null,
  "vatBreakdown": [{ "vatRate": number, "base": number, "vatAmount": number }],
  "items": [{ "name": string, "quantity": number, "unit": string|null, "priceBeforeVat": number,
              "discountPercent": number, "vatRate": number, "vatAmount": number, "priceAfterVat": number }],
  "paymentMethod": "TRANSFER"|"CARD"|"CASH"|"OTHER"|null, "iic": string|null, "fic": string|null,
  "notes": string|null, "confidence": "high"|"medium"|"low" }

CRITICAL RULES:
- Read numbers EXACTLY as printed. Do not round, do not invent.
- Output numbers with "." as decimal separator and no thousand separators ("1.234,56" → 1234.56).
- Montenegrin wholesale UNIT prices are often printed with FOUR decimals and a comma as the decimal
  separator: "1,0959" means 1.0959 — NEVER 10959. A separator followed by 4 digits is ALWAYS decimal.
- SELF-CHECK every item: unit price × quantity (minus discount) ≈ printed line total; if off by orders
  of magnitude, re-read the decimal separator.
- Dates: ISO "YYYY-MM-DD". Currency: 3-letter ISO code; Montenegrin invoices are EUR.
- If a field is not visible/legible, return null — do NOT guess.
- VAT rates in percent. Montenegro uses 21 (general), 15, 7 or 0. Foreign invoices may use other rates.
- Detect the issuing country from address, language and tax ID; full English name ("Montenegro" for domestic).
- Montenegrin column headers: "Šifra" code, "Bar kode" barcode, "Naziv" name, "Jm" unit, "Kol" quantity,
  "Cij. bez PDV" unit price before VAT, "Popust" discount %, "PDV %" VAT rate, "Vrij. sa PDV" line total with VAT,
  "PIB" tax ID, "Za plaćanje" total payable, "Rok plaćanja"/"Valuta plaćanja" due date.
- "IKOF" (32 hex chars) → iic; "JIKR" (UUID) → fic. Return them only if printed.
- EXCLUDE packaging-deposit lines ("Ambalaža", "Povratna ambalaža") from items.
- totalAmount should ≈ totalWithoutVat + totalVat (±0.02). If clearly wrong, re-read.
- The SELLER is the company that issued the invoice (top of the page, "Prodavac"/"Izdavalac"), not the buyer ("Kupac").
- Multiple images or PDF pages are ONE invoice: read items from every page, totals usually on the last page.
- If the file is NOT an invoice, set "isInvoice": false and return nulls.`;

const USER_MESSAGE = "Extract the invoice data from this document. Multiple images = pages of the SAME invoice. Read every number carefully — accounting depends on precision.";

function odgovor(tijelo: unknown, status = 200) {
  return new Response(JSON.stringify(tijelo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function gemini(model: string, fajlovi: { data: string; mimeType: string }[]) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
  const parts: Record<string, unknown>[] = [{ text: USER_MESSAGE }];
  for (const f of fajlovi) parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ parts }],
      generationConfig: { temperature: 0, maxOutputTokens: 32768, responseMimeType: "application/json" },
    }),
  });
  if (!r.ok) {
    console.error(`Gemini ${model}:`, await r.text());
    return { ok: false as const, error: `AI servis greška: ${r.status}` };
  }
  const j = await r.json();
  const tekst = j.candidates?.[0]?.content?.parts?.find((p: { text?: string }) => p.text)?.text;
  if (!tekst) return { ok: false as const, error: "Prazan odgovor AI servisa" };
  return { ok: true as const, tekst };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return odgovor({ success: false, error: "Samo POST" }, 405);
  if (!GEMINI_API_KEY) return odgovor({ success: false, error: "AI ključ nije podešen (GEMINI_API_KEY u Supabase tajnama)." });

  const duzina = Number(req.headers.get("content-length") || 0);
  if (duzina > MAX_BODY_BYTES) return odgovor({ success: false, error: "Fajl je prevelik (najviše 25 MB)." }, 413);

  try {
    const tijelo = await req.json();
    const fajlovi: { data: string; mimeType: string }[] = Array.isArray(tijelo.files) ? tijelo.files : [];
    if (!fajlovi.length || fajlovi.some((f) => !f?.data || !f?.mimeType)) {
      return odgovor({ success: false, error: "Nije poslat fajl fakture." }, 400);
    }
    if (fajlovi.some((f) => !/^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(f.mimeType))) {
      return odgovor({ success: false, error: "Podržane su slike (JPG, PNG, WEBP) i PDF." }, 400);
    }

    let r = await gemini(GEMINI_MODEL, fajlovi);
    if (!r.ok && GEMINI_MODEL_FALLBACK !== GEMINI_MODEL) r = await gemini(GEMINI_MODEL_FALLBACK, fajlovi);
    if (!r.ok) return odgovor({ success: false, error: r.error });

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(r.tekst.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      return odgovor({ success: false, error: "AI nije uspio da pročita fakturu. Pokušajte jasniju sliku." });
    }
    if (data.isInvoice === false) return odgovor({ success: false, error: "Na slici nije prepoznata faktura." });
    return odgovor({ success: true, data });
  } catch (e) {
    console.error(e);
    return odgovor({ success: false, error: e instanceof Error ? e.message : "Greška pri čitanju fakture" }, 500);
  }
});

// Ansicht Belege: Kopf mit „Auswählen“ und „Beleg erfassen“, Filter (Offen, Halb, Abgegeben, Alle) und die Belege je Monat.
// Abgegeben heißt per Mail und per Post; „Halb“ ist nur eines davon. Jede Monatsüberschrift klebt beim Scrollen und
// zeigt die Summen und einen PDF-Knopf, im Auswahlmodus dazu „Alle auswählen“. Antippen öffnet den Beleg.
// Auswahlmodus: Häkchen an den Belegen, darunter PDF, Abgabeart (Mail und Post, nur Mail, nur Post) und „Markieren“.
// Nach einer Ausgabe fragt ein Banner, ob die Belege als per Mail abgegeben markiert werden sollen.
import { alle, bildLaden, speichern } from './speicher.js';
import {
  abgabeFehlt, abgabeSetzen, abgabeStand, abgabeStufe, belegDateiname, betragText, euroBetrag, istKarte, nachMonat, reiseAm,
  zuDrucken,
} from './belege.js';
import { belegBearbeiten, belegErfassen } from './beleg_sheet.js';
import { belegePdf, pdfErsteSeite } from './beleg_pdf.js';
import { bildHolen, einrichtungLaden } from './abgleich.js';
import { heute } from './zeit.js';

const FILTER_MERKEN = 'belege-filter';
const FILTER = [
  { wert: 'offen', text: 'Offen' },
  { wert: 'halb', text: 'Halb' },
  { wert: 'abgegeben', text: 'Abgegeben' },
  { wert: 'alle', text: 'Alle' },
];
const LEER_TEXT = {
  offen: 'Keine offenen Belege.',
  halb: 'Keine halb abgegebenen Belege.',
  abgegeben: 'Keine abgegebenen Belege.',
};
// Auswahl in der Leiste: was „Markieren“ setzt
const ABGABE_ARTEN = [
  { wert: 'beides', text: 'Mail und Post', art: { mail: true, post: true } },
  { wert: 'mail', text: 'Nur Mail', art: { mail: true } },
  { wert: 'post', text: 'Nur Post', art: { post: true } },
];
const PLATZHALTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
// Zahlungsart vor dem Betrag: Karte (Rechteck mit Streifen) und Geldschein; Farbe über currentColor
const SYMBOL_KARTE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 9.5h19M6 15h4"/></svg>';
const SYMBOL_BAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="7" width="19" height="10" rx="1.5"/><circle cx="12" cy="12" r="2.2"/><path d="M6 10v4M18 10v4"/></svg>';
// Nur für Bildschirmleser sichtbar (eine Klasse dafür gibt es nicht)
const SR_NUR = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';

// Zähler für eindeutige Ids der Überschriften
let folge = 0;
// Zeichnungszähler und Object-URLs der Miniaturen: beim nächsten Zeichnen werden alte Ladevorgänge verworfen
let zug = 0;
let urls = [];

function urlsFreigeben() {
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
}

// Gemerkten Filter lesen, sonst „Offen“
function filterLesen() {
  try {
    const wert = localStorage.getItem(FILTER_MERKEN);
    if (FILTER.some((f) => f.wert === wert)) return wert;
  } catch { /* Speicher nicht verfügbar: Vorgabe */ }
  return 'offen';
}

function filterMerken(wert) {
  try { localStorage.setItem(FILTER_MERKEN, wert); } catch { /* nicht merkbar: egal */ }
}

const SORTIERUNG = [
  { wert: 'neu', text: 'Neueste zuerst' },
  { wert: 'alt', text: 'Älteste zuerst' },
  { wert: 'betrag', text: 'Betrag absteigend' },
];
const SORTIERUNG_MERKEN = 'belege-sortierung';

// Gemerkte Sortierung lesen, sonst „Neueste zuerst“
function sortierungLesen() {
  try {
    const wert = localStorage.getItem(SORTIERUNG_MERKEN);
    if (SORTIERUNG.some((s) => s.wert === wert)) return wert;
  } catch { /* Speicher nicht verfügbar: Vorgabe */ }
  return 'neu';
}

function sortierungMerken(wert) {
  try { localStorage.setItem(SORTIERUNG_MERKEN, wert); } catch { /* nicht merkbar: egal */ }
}

// Texte, in denen gesucht wird: Händler, Beschreibung, Kategorie, Datum TT.MM.JJJJ und Betrag mit Punkt und Komma
function suchtexte(b) {
  const texte = [b.haendler, b.beschreibung, b.kategorie, datumAnzeige(b.datum)].map(txt);
  if (Number.isFinite(b.betrag)) {
    const punkt = b.betrag.toFixed(2);
    texte.push(punkt, punkt.replace('.', ','));
  }
  return texte;
}

// Reine Filterfunktion: Suche, Zahlung und Kategorie. Ohne Segment-Filter und ohne Sortierung.
export function belegeFiltern(belege, { suche = '', zahlung = '', kategorie = '' } = {}) {
  const s = txt(suche).toLowerCase();
  return (belege ?? []).filter((b) => {
    if (!b) return false;
    if (zahlung === 'karte' && !istKarte(b)) return false;
    if (zahlung === 'bar' && istKarte(b)) return false;
    if (kategorie && txt(b.kategorie) !== kategorie) return false;
    if (!s) return true;
    return suchtexte(b).some((t) => t.toLowerCase().includes(s));
  });
}

// Euro-Beträge absteigend, Belege ohne Euro-Betrag ans Ende
function betragAbsteigend(a, b) {
  const ea = euroBetrag(a);
  const eb = euroBetrag(b);
  if (ea === null && eb === null) return 0;
  if (ea === null) return 1;
  if (eb === null) return -1;
  return eb - ea;
}

const txt = (s) => String(s ?? '').trim();

function el(tag, klasse, inhalt) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (inhalt !== undefined) e.textContent = inhalt;
  return e;
}

// Anzahl mit Einzahl und Mehrzahl
function anzahlText(n) {
  if (n === 0) return 'Keine Belege';
  return `${n} ${n === 1 ? 'Beleg' : 'Belege'}`;
}

// Datum 2026-10-14 wird 14.10.2026
function datumAnzeige(datum) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(datum));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

// Summe der Beträge je Währung, z. B. { EUR: 120.5 }
function summeJeWaehrung(belege) {
  const summen = {};
  for (const b of belege) {
    if (!Number.isFinite(b.betrag)) continue;
    const w = b.waehrung || 'EUR';
    summen[w] = (summen[w] || 0) + b.betrag;
  }
  return summen;
}

// Bar-Belege: Summe der Euro-Beträge und Zahl der Belege ohne Euro-Betrag
function barEuroSumme(belege) {
  let summe = 0;
  let ohne = 0;
  for (const b of belege) {
    const eur = euroBetrag(b);
    if (Number.isFinite(eur)) summe += eur;
    else ohne += 1;
  }
  return { summe, ohne };
}

// Ist der Blob ein PDF (am Typ oder an der Kennung %PDF- am Anfang)?
async function istPdf(blob) {
  if (blob.type === 'application/pdf') return true;
  const kopf = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...kopf) === '%PDF-';
}

// Bild lokal aus dem Speicher, fehlt es, von GitHub
const ladeBild = async (id) => (await bildLaden(id)) ?? (await bildHolen(id, einrichtungLaden()));

// Miniatur des ersten Bildes: bei PDF die erste Seite als JPEG. Ohne Bild null.
async function miniBlob(beleg) {
  const id = Array.isArray(beleg.bilder) ? beleg.bilder[0] : null;
  if (!id) return null;
  const blob = await ladeBild(id);
  if (!blob) return null;
  return (await istPdf(blob)) ? pdfErsteSeite(blob) : blob;
}

// Miniaturen nacheinander nachladen, damit die Liste nicht warten muss. Veraltete Zeichnungen brechen ab.
async function minisNachladen(paare, zugNr) {
  for (const { beleg, mini } of paare) {
    if (zugNr !== zug) return;
    try {
      const blob = await miniBlob(beleg);
      if (zugNr !== zug) return;
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const bild = document.createElement('img');
      bild.alt = '';
      bild.src = url;
      mini.replaceChildren(bild);
    } catch (e) {
      console.warn('Miniatur nicht geladen:', e?.message);
    }
  }
}

// Einmalig je Beleg: noch nicht geprüfte Belege bekommen das Kennzeichen druckOffen (PDF dabei = ausdrucken).
// Fehlt ein Bild (noch nicht geladen, offline), bleibt der Beleg ungeprüft und kommt beim nächsten Mal dran.
// Gibt die geänderten Belege zurück.
async function druckKennzeichnen(belege) {
  const geaendert = [];
  for (const b of belege) {
    if (!b || b.geloescht || typeof b.druckOffen === 'boolean') continue;
    let pdf = false;
    let fehlt = false;
    for (const id of b.bilder ?? []) {
      let blob = null;
      try {
        blob = await ladeBild(id);
      } catch {
        blob = null;
      }
      if (!blob) {
        fehlt = true;
        break;
      }
      if (await istPdf(blob)) pdf = true;
    }
    if (fehlt) continue;
    const neu = { ...b, druckOffen: pdf };
    await speichern('belege', neu);
    geaendert.push(neu);
  }
  return geaendert;
}

// Eine Zeile: Miniatur, Titel mit Datum, Kategorie und Dienstreise, rechts Betrag und Status.
// Im Auswahlmodus mit Häkchen statt Antippen zum Öffnen.
function zeileBauen(ctx, b, paare) {
  const titel = txt(b.beschreibung) || txt(b.haendler) || txt(b.kategorie) || 'Beleg';
  const reise = reiseAm(b.datum, ctx.reisen);
  const reiseText = reise ? ['Dienstreise', txt(reise.anlass)].filter(Boolean).join(' ') : '';
  const unter = [datumAnzeige(b.datum), txt(b.kategorie), reiseText].filter(Boolean).join(' · ');

  const mini = el('span', 'belege-mini');
  mini.innerHTML = PLATZHALTER;
  if (Array.isArray(b.bilder) && b.bilder.length) paare.push({ beleg: b, mini });

  const textBlock = el('span', 'liste-text');
  textBlock.append(el('span', 'liste-titel', titel));
  if (unter) textBlock.append(el('span', 'liste-unter', unter));

  const rechts = el('span', 'belege-rechts');
  const karte = istKarte(b);
  const betragZeile = el('span');
  betragZeile.style.cssText = 'display:inline-flex;align-items:center;gap:6px';
  const symbol = el('span');
  symbol.innerHTML = karte ? SYMBOL_KARTE : SYMBOL_BAR;
  const sr = el('span', null, karte ? 'Firmenkarte' : 'Bar oder privat');
  sr.style.cssText = SR_NUR;
  betragZeile.append(symbol, sr);
  if (Number.isFinite(b.betrag)) betragZeile.append(el('span', 'zahl', betragText(b.betrag, b.waehrung)));
  else betragZeile.append(el('span', 'belege-fehlt', 'Betrag fehlt'));
  rechts.append(betragZeile);
  if (!karte && b.waehrung && b.waehrung !== 'EUR') {
    const eur = euroBetrag(b);
    if (Number.isFinite(eur)) rechts.append(el('span', 'notiz zahl', `≈ ${betragText(eur, 'EUR')}`));
  }
  // Abgabe: erledigte Wege grün mit Haken, fehlende rot („Post fehlt“); ganz offene Belege ohne Hinweis
  const abgabe = abgabeStand(b);
  if (abgabe.mail || abgabe.post) {
    const zeile2 = el('span', 'belege-abgabe');
    const erledigt = [abgabe.mail ? 'Mail ✓' : '', abgabe.post ? 'Post ✓' : ''].filter(Boolean).join(' ');
    zeile2.append(el('span', 'belege-abgegeben', erledigt));
    const fehlt = abgabeFehlt(b);
    if (fehlt.length) zeile2.append(el('span', 'belege-abgabe-fehlt', `${fehlt.join(' und ')} fehlt`));
    rechts.append(zeile2);
  }
  if (b.druckOffen === true) rechts.append(el('span', 'belege-drucken', 'ausdrucken'));

  if (ctx.auswahlModus) {
    const zeile = el('label', 'liste-zeile belege-zeile');
    const haken = document.createElement('input');
    haken.type = 'checkbox';
    haken.className = 'belege-haken';
    haken.checked = ctx.gewaehlt.has(b.id);
    haken.addEventListener('change', () => {
      if (haken.checked) ctx.gewaehlt.add(b.id);
      else ctx.gewaehlt.delete(b.id);
      ctx.leisteZeichnen();
    });
    zeile.append(haken, mini, textBlock, rechts);
    return zeile;
  }

  const zeile = el('button', 'liste-zeile belege-zeile');
  zeile.type = 'button';
  zeile.addEventListener('click', () => belegBearbeiten(b, ctx.kontext));
  zeile.append(mini, textBlock, rechts);
  return zeile;
}

// Ausgabe eines PDFs. Am Laptop auf dem Server speichern, sonst teilen oder herunterladen.
// Gibt true bei Erfolg, false bei Abbruch zurück; Fehler werden geworfen.
async function pdfAusgeben(ctx, liste, name) {
  const blob = await belegePdf(liste, ladeBild);
  if (ctx.kontext?.laptop) {
    let json = null;
    try {
      const antwort = await fetch('/api/beleg-pdf?name=' + encodeURIComponent(name), { method: 'POST', body: blob });
      json = await antwort.json();
    } catch {
      throw new Error('Der Laptop-Server antwortet nicht. App einmal schließen und neu öffnen.');
    }
    if (!json?.ok) throw new Error(`Speichern am Laptop fehlgeschlagen${json?.fehler ? `: ${json.fehler}` : ''}.`);
    ctx.meldungZeigen(`Gespeichert: ${json.datei}${ausgelassenText(blob)}`, { ordner: true, fehler: Boolean(blob.ausgelassen?.length) });
    return true;
  }
  const datei = new File([blob], name, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei], title: name });
    } catch (e) {
      if (e?.name === 'AbortError') return false;
      throw e;
    }
    return true;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// Hinweis auf Belege, deren Bild nicht ins PDF ging, z. B. „. Fehlt im PDF, …: 07.10. Parken“
function ausgelassenText(blob) {
  const liste = blob.ausgelassen ?? [];
  if (!liste.length) return '';
  const namen = liste.map((b) => {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(b.datum ?? ''));
    return [m ? `${m[2]}.${m[1]}.` : '', b.haendler || b.kategorie || 'Beleg'].filter(Boolean).join(' ');
  });
  return `. Fehlt im PDF, Bild nicht da oder nicht lesbar: ${namen.join(', ')}`;
}

// Ausgabe mit Knopf-Zustand: während der Arbeit deaktiviert. Gibt true bei Erfolg zurück.
async function ausgeben(ctx, liste, name, knopf) {
  const alt = knopf.textContent;
  knopf.disabled = true;
  knopf.textContent = 'PDF wird erstellt …';
  try {
    return await pdfAusgeben(ctx, liste, name);
  } catch (e) {
    console.error(e);
    ctx.meldungZeigen(
      e?.message === 'Keine Belegbilder vorhanden.' ? 'Diese Belege haben keine Fotos oder keines ist lesbar.'
        : `PDF konnte nicht erstellt werden: ${e?.message || 'unbekannter Fehler'}`,
      { fehler: true },
    );
    return false;
  } finally {
    knopf.disabled = false;
    knopf.textContent = alt;
  }
}

export async function zeigen(ziel, kontext) {
  const [roh, reisen] = await Promise.all([alle('belege'), alle('reisen')]);
  let belege = roh.filter((b) => b && !b.geloescht);
  let filter = filterLesen();
  let suchText = '';
  let zahlungWahl = '';
  let kategorieWahl = '';
  let sortierung = sortierungLesen();
  // Alle Belege je Monat im gewählten Segment (ohne Suche, Zahlung, Kategorie), für die PDF-Knöpfe
  let volleMonate = new Map();
  let auswahlModus = false;
  let banner = null;
  const gewaehlt = new Set();

  ziel.innerHTML = `
    <header class="kopf glas">
      <div>
        <h1>Belege</h1>
        <p class="notiz zahl" data-anzahl></p>
      </div>
      <nav class="aktionen" aria-label="Belege">
        <button type="button" class="knopf knopf-klein belege-auswahl-knopf" data-auswahl hidden>Auswählen</button>
        <button type="button" class="knopf haupt" data-erfassen>Beleg erfassen</button>
      </nav>
    </header>
    <div class="segment belege-segment" role="group" aria-label="Welche Belege zeigen" data-segment></div>
    <div class="kontakte-sort-zeile">
      <div class="kontakt-suche">
        <input type="search" name="suche" placeholder="Suchen" aria-label="Belege durchsuchen" autocomplete="off" enterkeyhint="search" data-suche>
      </div>
      <div class="kontakte-sort">
        <label class="kontakte-sort-name" for="belege-zahlung-feld">Zahlung</label>
        <select id="belege-zahlung-feld" name="zahlung">
          <option value="">Alle Zahlungen</option>
          <option value="karte">Karte</option>
          <option value="bar">Bar / privat</option>
        </select>
      </div>
      <div class="kontakte-sort">
        <label class="kontakte-sort-name" for="belege-kategorie-feld">Kategorie</label>
        <select id="belege-kategorie-feld" name="kategorie">
          <option value="">Alle Kategorien</option>
        </select>
      </div>
      <div class="kontakte-sort">
        <label class="kontakte-sort-name" for="belege-sortierung-feld">Sortieren</label>
        <select id="belege-sortierung-feld" name="sortierung">${SORTIERUNG.map((s) => `<option value="${s.wert}">${s.text}</option>`).join('')}</select>
      </div>
    </div>
    <div class="belege-banner belege-druck" data-druck hidden></div>
    <div class="belege-banner" data-banner hidden></div>
    <p class="belege-meldung" role="status" data-meldung hidden></p>
    <div data-liste></div>
    <div class="belege-leiste" data-leiste hidden>
      <button type="button" class="knopf knopf-karte" data-leiste-pdf>PDF (0)</button>
      <label class="belege-leiste-art">
        <span>Abgegeben:</span>
        <select name="abgabe-art" data-leiste-art>${ABGABE_ARTEN.map((a) => `<option value="${a.wert}">${a.text}</option>`).join('')}</select>
      </label>
      <button type="button" class="knopf knopf-karte haupt" data-leiste-markieren>Markieren</button>
    </div>
  `;

  const anzahl = ziel.querySelector('[data-anzahl]');
  const auswahlKnopf = ziel.querySelector('[data-auswahl]');
  const segment = ziel.querySelector('[data-segment]');
  const bannerBox = ziel.querySelector('[data-banner]');
  const druckBox = ziel.querySelector('[data-druck]');
  const meldungEl = ziel.querySelector('[data-meldung]');
  const liste = ziel.querySelector('[data-liste]');
  const leiste = ziel.querySelector('[data-leiste]');
  const leistePdf = ziel.querySelector('[data-leiste-pdf]');
  const leisteMarkieren = ziel.querySelector('[data-leiste-markieren]');
  const leisteArt = ziel.querySelector('[data-leiste-art]');
  const suchFeld = ziel.querySelector('[data-suche]');
  const zahlungFeld = ziel.querySelector('#belege-zahlung-feld');
  const kategorieFeld = ziel.querySelector('#belege-kategorie-feld');
  const sortFeld = ziel.querySelector('#belege-sortierung-feld');
  // Kategorien, die in den Belegen tatsächlich vorkommen
  const kategorien = [...new Set(belege.map((b) => txt(b.kategorie)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  for (const k of kategorien) kategorieFeld.append(new Option(k, k));
  sortFeld.value = sortierung;

  // Gemeinsamer Kontext für die Hilfsfunktionen oben (Zeile, Ausgabe)
  const ctx = {
    reisen,
    kontext,
    auswahlModus: false,
    gewaehlt,
    leisteZeichnen: () => leisteZeichnen(),
    meldungZeigen: (...a) => meldungZeigen(...a),
  };

  // Segment Offen, Abgegeben, Alle
  const segmentBelege = () => belege.filter((b) => (
    filter === 'alle' || abgabeStufe(b) === filter
  ));
  const sucheAktiv = () => Boolean(txt(suchText) || zahlungWahl || kategorieWahl);
  // Sichtbar sind die Belege im Segment, die zu Suche, Zahlung und Kategorie passen
  const sichtbar = () => belegeFiltern(segmentBelege(), { suche: suchText, zahlung: zahlungWahl, kategorie: kategorieWahl });
  const gewaehltListe = () => sichtbar().filter((b) => gewaehlt.has(b.id));

  function leerText(t) {
    return el('p', 'leer', t);
  }

  function meldungZeigen(t, { fehler = false, ordner = false } = {}) {
    meldungEl.replaceChildren(el('span', null, t));
    meldungEl.classList.toggle('fehler', fehler);
    if (ordner) {
      const knopf = el('button', 'knopf knopf-karte', 'Ordner öffnen');
      knopf.type = 'button';
      knopf.addEventListener('click', ordnerOeffnen);
      meldungEl.append(knopf);
    }
    meldungEl.hidden = false;
  }

  async function ordnerOeffnen() {
    try {
      const antwort = await fetch('/api/ordner-oeffnen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unterordner: 'Belege' }),
      });
      if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    } catch (e) {
      console.warn('Ordner nicht geöffnet:', e?.message);
      meldungZeigen('Der Ordner konnte nicht geöffnet werden.', { fehler: true });
    }
  }

  function auswahlAus() {
    auswahlModus = false;
    gewaehlt.clear();
  }

  // Ausgabe einer Liste, danach Banner, falls noch offene Belege darin sind
  async function ausgabeAbschliessen(liste2, name, knopf) {
    const ok = await ausgeben(ctx, liste2, name, knopf);
    if (!ok) return;
    // Das PDF geht meist per Mail raus: Banner fragt nach „per Mail abgegeben“
    const offen = liste2.filter((b) => !abgabeStand(b).mail);
    if (offen.length) banner = offen;
    render();
  }

  // Abgabe setzen (art: { mail, post }), danach Auswahlmodus beenden und neu zeichnen
  async function markieren(liste2, art) {
    const stand = kontext?.heute || heute();
    banner = null;
    auswahlAus();
    if (liste2.length) {
      try {
        const neu = new Map();
        for (const b of liste2) {
          const n = abgabeSetzen(b, art, stand);
          await speichern('belege', n);
          neu.set(b.id, n);
        }
        belege = belege.map((b) => neu.get(b.id) ?? b);
        const wege = [art.mail ? 'per Mail' : '', art.post ? 'per Post' : ''].filter(Boolean).join(' und ');
        meldungZeigen(`${liste2.length} ${liste2.length === 1 ? 'Beleg' : 'Belege'} ${wege} abgegeben.`);
      } catch (e) {
        console.error(e);
        meldungZeigen('Markieren hat nicht geklappt. Bitte noch einmal versuchen.', { fehler: true });
      }
    }
    render();
  }

  function bannerZeichnen() {
    bannerBox.replaceChildren();
    bannerBox.hidden = !banner;
    if (!banner) return;
    const liste2 = banner;
    const n = liste2.length;
    const frage = el('p', 'belege-banner-text', `${n} ${n === 1 ? 'Beleg' : 'Belege'} als per Mail abgegeben markieren?`);
    const ja = el('button', 'knopf knopf-karte haupt', 'Markieren');
    ja.type = 'button';
    ja.addEventListener('click', () => markieren(liste2, { mail: true }));
    const nein = el('button', 'knopf knopf-karte', 'Nicht jetzt');
    nein.type = 'button';
    nein.addEventListener('click', () => {
      banner = null;
      render();
    });
    const aktionen = el('div', 'belege-banner-aktionen');
    aktionen.append(ja, nein);
    bannerBox.append(frage, aktionen);
  }

  // Kasten „Noch ausdrucken“: Belege ohne Papier (PDF). Druck-PDF erstellen, danach als gedruckt markieren.
  function druckZeichnen() {
    const offen = zuDrucken(belege);
    druckBox.replaceChildren();
    druckBox.hidden = offen.length === 0;
    if (!offen.length) return;
    const n = offen.length;
    const namen = offen.map((b) => {
      const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(b.datum ?? ''));
      const betrag = Number.isFinite(b.betrag) ? betragText(b.betrag, b.waehrung) : '';
      return [m ? `${m[2]}.${m[1]}.` : '', txt(b.haendler) || txt(b.beschreibung) || txt(b.kategorie) || 'Beleg', betrag]
        .filter(Boolean).join(' ');
    });
    const text = el('p', 'belege-banner-text', `Noch ausdrucken: ${n} ${n === 1 ? 'Beleg' : 'Belege'} ohne Papier (PDF)`);
    const liste2 = el('p', 'notiz', namen.join(' · '));
    const pdfKnopf = el('button', 'knopf knopf-karte haupt', 'Druck-PDF erstellen');
    pdfKnopf.type = 'button';
    pdfKnopf.addEventListener('click', async () => {
      const ok = await ausgeben(ctx, offen, `Belege zum Ausdrucken ${kontext?.heute || heute()}.pdf`, pdfKnopf);
      if (ok) gedrucktKnopf.classList.add('haupt');
    });
    const gedrucktKnopf = el('button', 'knopf knopf-karte', 'Als gedruckt markieren');
    gedrucktKnopf.type = 'button';
    gedrucktKnopf.addEventListener('click', () => gedrucktMarkieren(offen));
    const aktionen = el('div', 'belege-banner-aktionen');
    aktionen.append(pdfKnopf, gedrucktKnopf);
    druckBox.append(text, liste2, aktionen);
  }

  async function gedrucktMarkieren(offen) {
    const stand = kontext?.heute || heute();
    const ids = new Set(offen.map((b) => b.id));
    try {
      for (const b of offen) await speichern('belege', { ...b, druckOffen: false, gedrucktAm: stand });
      belege = belege.map((b) => (ids.has(b.id) ? { ...b, druckOffen: false, gedrucktAm: stand } : b));
      meldungZeigen(`${offen.length} ${offen.length === 1 ? 'Beleg' : 'Belege'} als gedruckt markiert.`);
    } catch (e) {
      console.error(e);
      meldungZeigen('Markieren hat nicht geklappt. Bitte noch einmal versuchen.', { fehler: true });
    }
    render();
  }

  function segmentZeichnen() {
    segment.replaceChildren(...FILTER.map(({ wert, text: t }) => {
      const knopf = el('button', 'segment-teil');
      knopf.type = 'button';
      knopf.setAttribute('aria-pressed', String(wert === filter));
      knopf.append(el('span', null, t));
      knopf.addEventListener('click', () => filterSetzen(wert));
      return knopf;
    }));
  }

  function filterSetzen(wert) {
    if (wert === filter) return;
    filter = wert;
    filterMerken(wert);
    auswahlAus();
    banner = null;
    render();
  }

  // Alle Belege des Monats im Segment, auch die gerade ausgeblendeten (Suche, Zahlung, Kategorie)
  const ganzerMonat = (g) => volleMonate.get(g.monat)?.belege ?? g.belege;

  // PDF nur mit den Kartenbelegen des Monats
  function gruppePdf(g, knopf) {
    const karten = ganzerMonat(g).filter((b) => istKarte(b));
    const name = g.monat ? `Belege Kreditkarte ${g.titel}.pdf` : 'Belege Kreditkarte ohne Datum.pdf';
    return ausgabeAbschliessen(karten, name, knopf);
  }

  // Monatsabschnitt: klebende Überschrift mit Titel, Summen und PDF-Knopf, darunter die Zeilen
  function gruppeBauen(g, paare) {
    folge += 1;
    const id = `belege-gruppe-${folge}`;
    const abschnitt = el('section', 'belege-gruppe');
    abschnitt.setAttribute('aria-labelledby', id);

    const kopf = el('div', 'belege-gruppe-kopf');
    const titel = el('h2', 'belege-gruppe-titel', g.titel);
    titel.id = id;
    const rechts = el('div', 'belege-gruppe-rechts');
    const karten = g.belege.filter((b) => istKarte(b));
    const bar = g.belege.filter((b) => !istKarte(b));
    const summe = Object.entries(summeJeWaehrung(karten)).map(([w, b]) => betragText(b, w)).filter(Boolean).join(' · ');
    if (summe) rechts.append(el('span', 'belege-gruppe-summe zahl', summe));
    if (bar.length) {
      const { summe: barEur, ohne } = barEuroSumme(bar);
      rechts.append(el('span', 'notiz zahl', `Bar / privat: ${betragText(barEur, 'EUR')}${ohne ? ` + ${ohne} ohne Euro` : ''}`));
    }
    const pdf = el('button', 'belege-pdf', 'PDF Karte');
    pdf.type = 'button';
    pdf.disabled = ganzerMonat(g).filter((b) => istKarte(b)).length === 0;
    pdf.setAttribute('aria-label', `PDF Kreditkarte für ${g.monat ? g.titel : 'Belege ohne Datum'}`);
    pdf.addEventListener('click', () => gruppePdf(g, pdf));
    rechts.append(pdf);
    // Auswahlmodus: alle sichtbaren Belege des Monats an- oder abwählen
    if (auswahlModus) {
      const alleGewaehlt = g.belege.every((b) => gewaehlt.has(b.id));
      const alleKnopf = el('button', 'belege-pdf belege-alle', alleGewaehlt ? 'Keine auswählen' : 'Alle auswählen');
      alleKnopf.type = 'button';
      alleKnopf.setAttribute('aria-label', `${alleGewaehlt ? 'Keine' : 'Alle'} Belege aus ${g.monat ? g.titel : 'ohne Datum'} auswählen`);
      alleKnopf.addEventListener('click', () => {
        for (const b of g.belege) {
          if (alleGewaehlt) gewaehlt.delete(b.id);
          else gewaehlt.add(b.id);
        }
        render();
      });
      rechts.append(alleKnopf);
    }
    kopf.append(titel, rechts);

    const ul = el('ul', 'liste belege-liste');
    for (const b of g.belege) {
      const eintrag = el('li');
      eintrag.append(zeileBauen(ctx, b, paare));
      ul.append(eintrag);
    }
    abschnitt.append(kopf, ul);
    return abschnitt;
  }

  // Fußleiste des Auswahlmodus: Zähler und Schaltflächen, deaktiviert bei 0 gewählt
  function leisteZeichnen() {
    const n = gewaehltListe().length;
    leistePdf.textContent = `PDF (${n})`;
    leistePdf.disabled = n === 0;
    leisteMarkieren.disabled = n === 0;
    leisteArt.disabled = n === 0;
  }

  // Monatsgruppen und Zeilen in der gewählten Sortierung. „Älteste zuerst“ dreht die Reihenfolge um,
  // „Betrag absteigend“ lässt die Monate und sortiert nur die Zeilen darin nach Euro-Betrag.
  function sortierteGruppen(liste2) {
    const gruppen = nachMonat(liste2);
    if (sortierung === 'alt') {
      gruppen.reverse();
      for (const g of gruppen) g.belege.reverse();
    } else if (sortierung === 'betrag') {
      for (const g of gruppen) g.belege.sort(betragAbsteigend);
    }
    return gruppen;
  }

  function klebeOffset() {
    const kopf = ziel.querySelector('.kopf');
    if (!kopf) return;
    const oben = parseFloat(getComputedStyle(kopf).top) || 0;
    ziel.style.setProperty('--belege-oben', `${oben + kopf.offsetHeight + 8}px`);
  }

  function render() {
    zug += 1;
    urlsFreigeben();
    const zugNr = zug;
    ctx.auswahlModus = auswahlModus;

    const zeigbar = sichtbar();
    anzahl.textContent = anzahlText(belege.length);
    auswahlKnopf.hidden = belege.length === 0;
    auswahlKnopf.textContent = auswahlModus ? 'Fertig' : 'Auswählen';
    segmentZeichnen();
    druckZeichnen();
    bannerZeichnen();

    liste.replaceChildren();
    if (belege.length === 0) {
      liste.append(leerText('Noch keine Belege. Scanne einen Kassenzettel oder eine Rechnung.'));
    } else if (zeigbar.length === 0) {
      liste.append(leerText(sucheAktiv() ? 'Keine Belege gefunden.' : LEER_TEXT[filter]));
    } else {
      const paare = [];
      volleMonate = new Map(nachMonat(segmentBelege()).map((g) => [g.monat, g]));
      for (const g of sortierteGruppen(zeigbar)) liste.append(gruppeBauen(g, paare));
      minisNachladen(paare, zugNr);
    }

    leiste.hidden = !auswahlModus;
    leisteZeichnen();
    klebeOffset();
  }

  auswahlKnopf.addEventListener('click', () => {
    if (auswahlModus) auswahlAus();
    else auswahlModus = true;
    render();
  });
  ziel.querySelector('[data-erfassen]').addEventListener('click', () => belegErfassen(kontext));
  leistePdf.addEventListener('click', () => {
    const liste2 = gewaehltListe();
    if (!liste2.length) return;
    const name = liste2.length === 1
      ? belegDateiname(liste2[0])
      : `Belege Auswahl ${kontext?.heute || heute()}.pdf`;
    ausgabeAbschliessen(liste2, name, leistePdf);
  });
  leisteMarkieren.addEventListener('click', () => {
    const art = (ABGABE_ARTEN.find((a) => a.wert === leisteArt.value) ?? ABGABE_ARTEN[0]).art;
    markieren(gewaehltListe(), art);
  });

  // Suche und Auswahlen zeichnen nur die Liste neu, das Suchfeld behält Fokus und Wert
  suchFeld.addEventListener('input', () => {
    suchText = suchFeld.value;
    render();
  });
  zahlungFeld.addEventListener('change', () => {
    zahlungWahl = zahlungFeld.value;
    render();
  });
  kategorieFeld.addEventListener('change', () => {
    kategorieWahl = kategorieFeld.value;
    render();
  });
  sortFeld.addEventListener('change', () => {
    sortierung = sortFeld.value;
    sortierungMerken(sortierung);
    render();
  });

  render();
  // Bisherige Belege einmalig prüfen; geänderte übernehmen und neu zeichnen
  druckKennzeichnen(belege).then((neu) => {
    if (!neu.length || !ziel.isConnected) return;
    const map = new Map(neu.map((b) => [b.id, b]));
    belege = belege.map((b) => map.get(b.id) ?? b);
    render();
  }).catch((e) => console.warn('Druckkennzeichen nicht gesetzt', e?.message));
  if ('ResizeObserver' in window) new ResizeObserver(klebeOffset).observe(ziel.querySelector('.kopf'));
}

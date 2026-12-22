// Abgleich mit einem privaten GitHub-Repo. Die Sicherung liegt dort verschlüsselt als Datei.
// Ablauf: holen, entschlüsseln, zusammenführen, nur bei Unterschied verschlüsselt hochladen.
// Danach die Bilder: jedes noch nicht hochgeladene Bild als eigene verschlüsselte Datei.
// Token und Passwort bleiben auf dem Gerät (localStorage) und gehen nie in Logs oder den Export.

import { alle, exportieren, importieren, bilderOhneUpload, bildHochgeladen, bildLaden, bildAblegen } from './speicher.js';
import { verschluesseln, entschluesseln, b64Utf8AusText, textAusB64Utf8 } from './krypto.js';

const EINRICHTUNG_SCHLUESSEL = 'zeit.abgleich';
const LISTEN = ['bloecke', 'abwesenheiten', 'reisen', 'kontakte', 'belege', 'ablage'];

// Einrichtung laden. Bei Fehler oder fehlender Einrichtung: null.
export function einrichtungLaden() {
  try {
    const roh = localStorage.getItem(EINRICHTUNG_SCHLUESSEL);
    if (!roh) return null;
    const e = JSON.parse(roh);
    return e && typeof e === 'object' ? e : null;
  } catch {
    return null;
  }
}

// Nur die vier Felder speichern, sonst nichts.
export function einrichtungSpeichern(e) {
  const { repo, token, passwort, pfad } = e;
  localStorage.setItem(EINRICHTUNG_SCHLUESSEL, JSON.stringify({ repo, token, passwort, pfad }));
}

export function einrichtungLoeschen() {
  localStorage.removeItem(EINRICHTUNG_SCHLUESSEL);
}

// Vergleichsform eines Exports: Listen nach id sortiert, Schlüssel rekursiv sortiert, als JSON.
// So sehen gleiche Inhalte auch gleich aus, egal in welcher Reihenfolge sie gespeichert wurden.
function sortiereSchluessel(wert) {
  if (Array.isArray(wert)) return wert.map(sortiereSchluessel);
  if (wert && typeof wert === 'object') {
    const aus = {};
    for (const k of Object.keys(wert).sort()) aus[k] = sortiereSchluessel(wert[k]);
    return aus;
  }
  return wert;
}

export function normalisiert(daten) {
  const kopie = { ...daten };
  for (const name of LISTEN) {
    if (Array.isArray(kopie[name])) {
      kopie[name] = [...kopie[name]].sort((a, b) => {
        const x = String(a?.id), y = String(b?.id);
        return x < y ? -1 : x > y ? 1 : 0;
      });
    }
  }
  return JSON.stringify(sortiereSchluessel(kopie));
}

// Adresse einer Datei im Repo. teile: Pfadteile relativ zum Repo-Wurzel.
// z. B. https://api.github.com/repos/besitzer/name/contents/daten.json.enc
function adresseFuer(e, teile) {
  const repo = repoName(e.repo).split('/').map(encodeURIComponent).join('/');
  const pfad = teile.map(encodeURIComponent).join('/');
  return `https://api.github.com/repos/${repo}/contents/${pfad}`;
}

// Adresse der Hauptdatei.
function adresse(e) {
  return adresseFuer(e, String(e.pfad).split('/'));
}

// Adresse eines Bildes: Ordner „bilder“ neben der Hauptdatei, z. B. bilder/<id>.enc
// (liegt die Hauptdatei in einem Unterordner, liegt bilder/ daneben).
function bildAdresse(e, id) {
  const teile = String(e.pfad).split('/');
  teile.pop(); // Dateiname der Hauptdatei weg, der Ordner bleibt
  return adresseFuer(e, [...teile, 'bilder', id + '.enc']);
}

// Nimmt auch die ganze Adresse oder Leerzeichen: „https://github.com/name/repo.git “ → „name/repo“.
export function repoName(text) {
  return String(text || '').trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
}

function kopf(token, mitInhalt) {
  const k = { 'Authorization': 'Bearer ' + String(token).trim(), 'Accept': 'application/vnd.github+json' };
  if (mitInhalt) k['Content-Type'] = 'application/json';
  return k;
}

// Fehlerhafte Antwort in die passenden Fehlertexte umwandeln.
function pruefeStatus(antwort) {
  if (antwort.ok) return;
  if (antwort.status === 401) {
    throw new Error('Der Token wird nicht angenommen.');
  }
  if (antwort.status === 403) {
    throw new Error('Der Token darf nicht schreiben: bei „Contents“ muss „Read and write“ stehen.');
  }
  if (antwort.status === 404) {
    throw new Error('Repository nicht gefunden oder der Token hat keinen Zugriff darauf.');
  }
  throw new Error(`GitHub meldet einen Fehler (${antwort.status}).`);
}

// Netzfehler wie HTTP-Fehler behandeln.
async function anfrage(fetchFn, url, opt) {
  try {
    return await fetchFn(url, opt);
  } catch {
    throw new Error('GitHub ist nicht erreichbar (keine Verbindung).');
  }
}

function pruefeEinrichtung(e) {
  if (!e?.repo || !e?.token || !e?.passwort || !e?.pfad) {
    throw new Error('Der Abgleich ist noch nicht eingerichtet.');
  }
}

// Dateiinhalt (Base64) aus der Antwort der Contents-API. Ab 1 MB liefert GitHub dort keinen Inhalt
// (encoding „none“), dann die Datei roh nachladen und selbst wieder in Base64 wandeln.
async function inhaltB64(json, fetchFn, url, e) {
  if (json.content && json.encoding !== 'none') return json.content;
  if (!json.size) return json.content ?? '';
  const roh = await anfrage(fetchFn, url, {
    method: 'GET', headers: { ...kopf(e.token, false), 'Accept': 'application/vnd.github.raw' }, cache: 'no-store',
  });
  pruefeStatus(roh);
  return b64Utf8AusText(await roh.text());
}

// Ferndatei holen. 404 heißt: noch nichts auf GitHub, dann null.
async function holen(e, fetchFn) {
  const antwort = await anfrage(fetchFn, adresse(e), {
    method: 'GET', headers: kopf(e.token, false), cache: 'no-store',
  });
  if (antwort.status === 404) return null;
  pruefeStatus(antwort);
  const json = await antwort.json();
  return { content: await inhaltB64(json, fetchFn, adresse(e), e), sha: json.sha };
}

// Ein Durchlauf. Bei Konflikt (409/422) wird der Aufrufer es noch einmal versuchen.
async function abgleichenEinmal(e, fetchFn, versuch) {
  const fern = await holen(e, fetchFn);
  let fernDaten = null;
  let geholt = false;
  if (fern) {
    fernDaten = await entschluesseln(textAusB64Utf8(fern.content), e.passwort);
    await importieren(fernDaten);
    geholt = true;
  }
  const lokal = await exportieren();
  // Gleicher Inhalt auf beiden Seiten: nichts hochladen
  if (fernDaten && normalisiert(lokal) === normalisiert(fernDaten)) {
    return { hochgeladen: false, geholt, wiederholen: false };
  }
  const koerper = {
    message: 'Abgleich',
    content: b64Utf8AusText(await verschluesseln(lokal, e.passwort)),
  };
  if (fern) koerper.sha = fern.sha; // ohne sha legt GitHub die Datei neu an
  const antwort = await anfrage(fetchFn, adresse(e), {
    method: 'PUT', headers: kopf(e.token, true), cache: 'no-store', body: JSON.stringify(koerper),
  });
  if ((antwort.status === 409 || antwort.status === 422) && versuch === 0) {
    return { wiederholen: true };
  }
  pruefeStatus(antwort);
  return { hochgeladen: true, geholt, wiederholen: false };
}

// Wie fetch für PUT, meldet aber den Anteil der gesendeten Bytes (0 bis 1). fetch selbst kennt keinen Sendefortschritt.
function sendenMitFortschritt(url, opt, beiAnteil) {
  return new Promise((fertig, fehler) => {
    const x = new XMLHttpRequest();
    x.open(opt.method, url);
    for (const [name, wert] of Object.entries(opt.headers ?? {})) x.setRequestHeader(name, wert);
    x.upload.onprogress = (ev) => { if (ev.lengthComputable && ev.total) beiAnteil(ev.loaded / ev.total); };
    x.onload = () => fertig({ ok: x.status >= 200 && x.status < 300, status: x.status });
    x.onerror = () => fehler(new Error('Netz'));
    x.onabort = x.onerror;
    x.send(opt.body);
  });
}

// Stand des Hochladens der Ablage-Dateien für den Balken (hochladen.js)
function uploadMelden(detail) {
  window.dispatchEvent(new CustomEvent('upload-stand', { detail }));
}

// Ein Bild als eigene verschlüsselte Datei hochladen (ohne sha: gibt es die Datei schon, kommt 422).
// Gibt true zurück, wenn das Bild danach auf GitHub liegt.
async function bildHochladen(e, fetchFn, bild, beiAnteil) {
  const inhalt = await verschluesseln({ typ: bild.typ, daten: bild.daten }, e.passwort);
  // Tests geben ein eigenes fetchFn mit, dann ohne Sendefortschritt
  const senden = beiAnteil && fetchFn === fetch ? (url, opt) => sendenMitFortschritt(url, opt, beiAnteil) : fetchFn;
  const antwort = await anfrage(senden, bildAdresse(e, bild.id), {
    method: 'PUT',
    headers: kopf(e.token, true),
    cache: 'no-store',
    body: JSON.stringify({ message: 'Bild', content: b64Utf8AusText(inhalt) }),
  });
  if (antwort.status === 422) return true; // schon da, zählt als erledigt
  pruefeStatus(antwort);
  return true;
}

// Alle offenen Bilder hochladen. Fehler brechen den Abgleich nicht ab, das Bild bleibt für den nächsten Lauf offen.
async function bilderAbgleichen(e, fetchFn) {
  let bilderHochgeladen = 0;
  let bilderOffen = 0;
  const offen = await bilderOhneUpload();
  if (!offen.length) return { bilderHochgeladen, bilderOffen };
  // Der Balken zählt nur Dateien der Ablage, nach Größe gewichtet (Belegfotos laufen still mit)
  const ablageIds = new Set((await alle('ablage')).filter((a) => !a.geloescht)
    .flatMap((a) => (a.dateien ?? []).map((d) => d.bildId)));
  const ablage = offen.filter((b) => ablageIds.has(b.id));
  const gesamt = ablage.reduce((n, b) => n + b.daten.length, 0) || 1;
  let gesendet = 0;
  let fertig = 0;
  let ablageOffen = 0;
  const stand = (zusatz = 0) => uploadMelden({
    laeuft: true, anteil: (gesendet + zusatz) / gesamt, fertig, dateien: ablage.length, offen: 0,
  });
  if (ablage.length) stand();
  for (const bild of offen) {
    const zaehlt = ablageIds.has(bild.id);
    try {
      await bildHochladen(e, fetchFn, bild, zaehlt ? (anteil) => stand(anteil * bild.daten.length) : null);
      await bildHochgeladen(bild.id);
      bilderHochgeladen++;
      if (zaehlt) fertig++;
    } catch {
      bilderOffen++;
      if (zaehlt) ablageOffen++;
    }
    if (zaehlt) {
      gesendet += bild.daten.length;
      stand();
    }
  }
  if (ablage.length) uploadMelden({ laeuft: false, anteil: 1, fertig, dateien: ablage.length, offen: ablageOffen });
  return { bilderHochgeladen, bilderOffen };
}

// Ein Bild holen, wenn es lokal fehlt. Gibt einen Blob oder null zurück (nicht auf GitHub).
export async function bildHolen(id, e, fetchFn = fetch) {
  const lokal = await bildLaden(id);
  if (lokal) return lokal;
  pruefeEinrichtung(e);
  const antwort = await anfrage(fetchFn, bildAdresse(e, id), {
    method: 'GET', headers: kopf(e.token, false), cache: 'no-store',
  });
  if (antwort.status === 404) return null;
  pruefeStatus(antwort);
  const json = await antwort.json();
  const inhalt = await entschluesseln(textAusB64Utf8(await inhaltB64(json, fetchFn, bildAdresse(e, id), e)), e.passwort);
  await bildAblegen({ id, typ: inhalt.typ, daten: inhalt.daten });
  return bildLaden(id);
}

async function abgleichenWirklich(e, fetchFn) {
  pruefeEinrichtung(e);
  let ergebnis = await abgleichenEinmal(e, fetchFn, 0);
  if (ergebnis.wiederholen) ergebnis = await abgleichenEinmal(e, fetchFn, 1);
  const bilder = await bilderAbgleichen(e, fetchFn);
  return { hochgeladen: ergebnis.hochgeladen, geholt: ergebnis.geholt, ...bilder };
}

// Eine Promise-Kette: Läuft schon ein Abgleich, wartet der nächste auf dessen Ende.
let kette = Promise.resolve();

// Gleicht mit GitHub ab. Gibt {hochgeladen, geholt, bilderHochgeladen, bilderOffen} zurück.
export function abgleichen(einrichtung, fetchFn = fetch) {
  const ergebnis = kette.then(() => abgleichenWirklich(einrichtung, fetchFn));
  kette = ergebnis.catch(() => {}); // Fehler nicht in die Kette weitergeben
  return ergebnis;
}

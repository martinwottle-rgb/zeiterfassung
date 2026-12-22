// Balken beim Hochladen der Ablage: schwebt über allen Ansichten und zeigt Prozent und Dateien.
// Der Stand kommt aus abgleich.js (Ereignis 'upload-stand'), Beginn und Ende des Laufs aus app.js ('abgleich-status').
const FERTIG_MS = 2500; // so lange bleibt „Hochgeladen“ stehen

let huelle = null;
let teile = null;
let laeuft = false; // ein Upload wird erwartet oder läuft
let ausTimer = null;
let nochmal = () => {};

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Prozent für die Anzeige: 100 erst, wenn GitHub alles bestätigt hat
export function prozent(anteil, fertig = false) {
  if (fertig) return 100;
  return Math.max(0, Math.min(99, Math.floor((Number(anteil) || 0) * 100)));
}

function bauen() {
  if (huelle) return;
  huelle = el('section', 'upload-balken glas');
  huelle.setAttribute('aria-label', 'Hochladen');
  huelle.hidden = true;
  const titel = el('span', 'upload-titel');
  titel.setAttribute('role', 'status');
  const zahl = el('span', 'upload-zahl zahl');
  const knopf = el('button', 'knopf knopf-karte', 'Nochmal');
  knopf.type = 'button';
  knopf.addEventListener('click', () => nochmal());
  const kopf = el('div', 'upload-kopf');
  kopf.append(titel, zahl, knopf);
  const spur = el('div', 'upload-spur');
  spur.setAttribute('role', 'progressbar');
  spur.setAttribute('aria-label', 'Hochgeladen');
  spur.setAttribute('aria-valuemin', '0');
  spur.setAttribute('aria-valuemax', '100');
  const fuellung = el('div', 'upload-fuellung');
  spur.append(fuellung);
  huelle.append(kopf, spur);
  document.body.append(huelle);
  teile = { titel, zahl, knopf, spur, fuellung };
}

function zeichnen(titel, wert, { fehler = false } = {}) {
  bauen();
  clearTimeout(ausTimer);
  huelle.hidden = false;
  if (teile.titel.textContent !== titel) teile.titel.textContent = titel;
  teile.zahl.textContent = `${wert} %`;
  teile.zahl.hidden = fehler;
  teile.spur.hidden = fehler;
  teile.knopf.hidden = !fehler;
  teile.spur.setAttribute('aria-valuenow', String(wert));
  teile.fuellung.style.transform = `scaleX(${wert / 100})`;
}

const dateienText = (n) => (n === 1 ? '1 Datei' : `${n} Dateien`);

function offenZeigen(n) {
  zeichnen(n > 0 ? `${dateienText(n)} noch nicht hochgeladen` : 'Noch nicht hochgeladen', 0, { fehler: true });
}

// Gleich nach dem Ablegen: Balken bei 0 %, bis der Abgleich die Dateien sendet
let erwartet = 0;
export function uploadErwarten(anzahl) {
  laeuft = true;
  erwartet = anzahl;
  zeichnen(`${dateienText(anzahl)} hochladen`, 0);
}

function aufStand({ detail }) {
  if (detail.laeuft) {
    laeuft = true;
    erwartet = detail.dateien;
    const nr = Math.min(detail.fertig + 1, detail.dateien);
    zeichnen(detail.dateien > 1 ? `Datei ${nr} von ${detail.dateien} hochladen` : '1 Datei hochladen', prozent(detail.anteil));
    return;
  }
  laeuft = false;
  if (detail.offen) {
    offenZeigen(detail.offen);
    return;
  }
  zeichnen(`${dateienText(detail.dateien)} hochgeladen`, 100);
  ausTimer = setTimeout(() => { huelle.hidden = true; }, FERTIG_MS);
}

// Der Abgleich ist vorbei, ohne dass die Dateien an der Reihe waren (z. B. keine Verbindung).
// Kurz warten: ein nachgeholter Lauf beginnt im selben Moment.
let abgleichLaeuft = false;
function aufAbgleich({ detail }) {
  abgleichLaeuft = detail.laeuft;
  if (detail.laeuft || !laeuft) return;
  setTimeout(() => {
    if (abgleichLaeuft || !laeuft) return;
    laeuft = false;
    offenZeigen(erwartet);
  }, 400);
}

// Einmal beim Start der App. neuVersuchen startet den Abgleich.
export function balkenStarten(neuVersuchen) {
  nochmal = neuVersuchen;
  window.addEventListener('upload-stand', aufStand);
  window.addEventListener('abgleich-status', aufAbgleich);
}

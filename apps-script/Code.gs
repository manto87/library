/**
 * Libreria di casa — API per la web app.
 *
 * Installazione (una volta sola):
 * 1. Dal foglio "Libreria di casa": Estensioni > Apps Script, incolla questo file.
 * 2. Esegui la funzione `setup` (menu in alto) e autorizza: nei log trovi la chiave.
 * 3. Esegui il deployment: Distribuisci > Nuovo deployment > App web,
 *    "Esegui come: Me", "Chi ha accesso: Chiunque". Copia l'URL che finisce con /exec.
 *
 * Lettura dei dorsi e delle copertine dalle foto (facoltativa):
 * Impostazioni progetto (ingranaggio) > Proprietà script > aggiungi UNA di queste:
 *   GEMINI_API_KEY     chiave di Google AI Studio (aistudio.google.com)
 *   ANTHROPIC_API_KEY  chiave della Claude Console (console.anthropic.com)
 * Facoltativo: VISION_MODEL per scegliere un modello diverso da quello predefinito.
 * Dopo ogni modifica al codice: Gestisci deployment > Modifica > Nuova versione.
 */

const SHEET_LIBRI = 'Libri';
const SHEET_RIPIANI = 'Ripiani';
const SHEET_PROPRIETARI = 'Proprietari';

// Ordine delle colonne nel foglio Libri (deve corrispondere alle intestazioni)
const COLS = ['id', 'isbn', 'titolo', 'autore', 'editore', 'anno',
              'proprietario', 'ripiano', 'note', 'copertina', 'aggiuntoIl', 'aggiuntoDa'];

/** Genera la chiave segreta e la salva nelle proprietà dello script. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('API_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('API_KEY', key);
  }
  Logger.log('Chiave API: ' + key);
}

/** Da eseguire solo se vuoi invalidare la chiave attuale (es. se è finita in mani sbagliate). */
function rigeneraChiave() {
  PropertiesService.getScriptProperties().deleteProperty('API_KEY');
  setup();
}

function doGet() {
  return json_({ ok: true, msg: 'Libreria di casa API attiva' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const key = PropertiesService.getScriptProperties().getProperty('API_KEY');
    if (!key || req.key !== key) return json_({ ok: false, error: 'Chiave non valida' });

    switch (req.action) {
      case 'init':        return json_({ ok: true, data: init_() });
      case 'add':         return json_({ ok: true, data: withLock_(() => add_(req.book)) });
      case 'addMany':     return json_({ ok: true, data: withLock_(() => addMany_(req.books)) });
      case 'vision':      return json_({ ok: true, data: vision_(req.mode, req.image) });
      case 'update':      return json_({ ok: true, data: withLock_(() => update_(req.book)) });
      case 'delete':      return json_({ ok: true, data: withLock_(() => remove_(req.id)) });
      case 'addRipiano':  return json_({ ok: true, data: withLock_(() => addRipiano_(req.ripiano)) });
      default:            return json_({ ok: false, error: 'Azione sconosciuta: ' + req.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ---------- azioni ----------

function init_() {
  return { libri: readLibri_(), ripiani: readRipiani_(), proprietari: readProprietari_(),
           vision: !!visionProvider_() };
}

function addMany_(books) {
  if (!Array.isArray(books) || !books.length) return [];
  const sh = sheet_(SHEET_LIBRI);
  let n = parseInt(nextId_(sh).slice(1), 10);
  const now = new Date();
  const rows = books.slice(0, 200).map(book => {
    const b = clean_(book);
    b.id = 'L' + String(n++).padStart(4, '0');
    b.aggiuntoIl = now;
    return toRow_(b);
  });
  sh.getRange(firstEmptyRow_(sh), 1, rows.length, COLS.length).setValues(rows);
  return rows.map(toBook_);
}

function add_(book) {
  const sh = sheet_(SHEET_LIBRI);
  const b = clean_(book);
  b.id = nextId_(sh);
  b.aggiuntoIl = new Date();
  sh.getRange(firstEmptyRow_(sh), 1, 1, COLS.length).setValues([toRow_(b)]);
  return toBook_(toRow_(b));
}

function update_(book) {
  const sh = sheet_(SHEET_LIBRI);
  const r = findRow_(sh, book.id);
  if (!r) throw new Error('Libro non trovato: ' + book.id);
  const current = toBook_(sh.getRange(r, 1, 1, COLS.length).getValues()[0]);
  const b = Object.assign(current, clean_(book), { id: current.id, aggiuntoIl: current.aggiuntoIl });
  // aggiuntoIl torna come stringa ISO: la riconverto in data
  b.aggiuntoIl = b.aggiuntoIl ? new Date(b.aggiuntoIl) : '';
  sh.getRange(r, 1, 1, COLS.length).setValues([toRow_(b)]);
  return toBook_(toRow_(b));
}

function remove_(id) {
  const sh = sheet_(SHEET_LIBRI);
  const r = findRow_(sh, id);
  if (!r) throw new Error('Libro non trovato: ' + id);
  sh.deleteRow(r);
  return { id: id };
}

function addRipiano_(rp) {
  const codice = String(rp.codice || '').trim().toUpperCase();
  if (!codice) throw new Error('Codice ripiano mancante');
  const existing = readRipiani_().find(x => x.codice === codice);
  if (existing) return existing;
  const sh = sheet_(SHEET_RIPIANI);
  const row = [codice, rp.stanza || '', rp.libreria || '', rp.ripiano || '', rp.note || ''];
  sh.getRange(firstEmptyRow_(sh), 1, 1, 5).setValues([row]);
  return { codice: codice, stanza: row[1], libreria: row[2], ripiano: row[3], note: row[4] };
}

// ---------- lettura dalle foto ----------

const PROMPTS = {
  spines:
    'La foto mostra libri su un ripiano, di solito visti di dorso. Elenca tutti i libri di cui riesci a leggere il dorso, ' +
    'nell\'ordine in cui appaiono (da sinistra a destra, o dall\'alto in basso se sono impilati). ' +
    'Per ciascuno indica titolo, autore ed editore così come sono scritti sul dorso (editore spesso è un logo o una sigla in fondo al dorso). ' +
    'Scrivi i nomi con la normale alternanza di maiuscole e minuscole, non tutto maiuscolo. ' +
    'Non inventare e non completare a memoria: se una parte non si legge lasciala vuota. ' +
    'In "certezza" metti "alta" se hai letto chiaramente il titolo, "media" se l\'hai dedotto da testo parziale, "bassa" se è incerto. ' +
    'In "illeggibili" metti il numero di dorsi che vedi ma non riesci a leggere.',
  cover:
    'La foto mostra la copertina, il retro o il frontespizio di un libro. Estrai titolo (con eventuale sottotitolo dopo i due punti), ' +
    'autore o autori separati da virgola, editore, anno di pubblicazione se scritto, e ISBN se visibile (solo cifre). ' +
    'Scrivi i nomi con la normale alternanza di maiuscole e minuscole. Non inventare: lascia vuoto ciò che non si legge.'
};

const SCHEMAS = {
  spines: { type: 'OBJECT', properties: {
    libri: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      titolo: { type: 'STRING' }, autore: { type: 'STRING' }, editore: { type: 'STRING' },
      certezza: { type: 'STRING', enum: ['alta', 'media', 'bassa'] } }, required: ['titolo', 'autore', 'editore', 'certezza'] } },
    illeggibili: { type: 'INTEGER' } }, required: ['libri', 'illeggibili'] },
  cover: { type: 'OBJECT', properties: {
    titolo: { type: 'STRING' }, autore: { type: 'STRING' }, editore: { type: 'STRING' },
    anno: { type: 'STRING' }, isbn: { type: 'STRING' } }, required: ['titolo', 'autore', 'editore', 'anno', 'isbn'] }
};

function visionProvider_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('GEMINI_API_KEY')) return 'gemini';
  if (p.getProperty('ANTHROPIC_API_KEY')) return 'anthropic';
  return '';
}

function vision_(mode, imageB64) {
  if (!PROMPTS[mode]) throw new Error('Modalità non valida');
  if (!imageB64 || imageB64.length < 1000) throw new Error('Immagine mancante');
  const provider = visionProvider_();
  if (!provider) throw new Error('Lettura foto non configurata: aggiungi GEMINI_API_KEY o ANTHROPIC_API_KEY nelle proprietà dello script');
  const out = provider === 'gemini' ? gemini_(mode, imageB64) : anthropic_(mode, imageB64);
  if (mode === 'spines') {
    out.libri = (out.libri || []).filter(b => b && String(b.titolo || '').trim());
    out.illeggibili = out.illeggibili || 0;
  }
  return out;
}

function gemini_(mode, imageB64) {
  const p = PropertiesService.getScriptProperties();
  const key = p.getProperty('GEMINI_API_KEY');
  const custom = p.getProperty('VISION_MODEL');
  const models = custom ? [custom] : ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];
  const body = {
    contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: imageB64 } }, { text: PROMPTS[mode] }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: SCHEMAS[mode] }
  };
  let lastErr = '';
  for (const model of models) {
    const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
      payload: JSON.stringify(body), muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    const txt = res.getContentText();
    if (code === 404) { lastErr = 'modello ' + model + ' non disponibile'; continue; } // provo il successivo
    if (code !== 200) throw new Error('Gemini ' + code + ': ' + shortErr_(txt));
    const j = JSON.parse(txt);
    const part = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts &&
      j.candidates[0].content.parts.find(x => x.text);
    if (!part) throw new Error('Gemini non ha restituito testo');
    return parseJson_(part.text);
  }
  throw new Error('Gemini: ' + lastErr);
}

function anthropic_(mode, imageB64) {
  const p = PropertiesService.getScriptProperties();
  const model = p.getProperty('VISION_MODEL') || 'claude-sonnet-5-5';
  const fields = mode === 'spines'
    ? '{"libri":[{"titolo":"","autore":"","editore":"","certezza":"alta|media|bassa"}],"illeggibili":0}'
    : '{"titolo":"","autore":"","editore":"","anno":"","isbn":""}';
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json',
    headers: { 'x-api-key': p.getProperty('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({
      model: model, max_tokens: 4000, temperature: 0,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageB64 } },
        { type: 'text', text: PROMPTS[mode] + ' Rispondi solo con JSON valido in questo formato: ' + fields }
      ] }]
    }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Anthropic ' + res.getResponseCode() + ': ' + shortErr_(res.getContentText()));
  const j = JSON.parse(res.getContentText());
  const t = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  return parseJson_(t);
}

function parseJson_(t) {
  const s = String(t).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  return JSON.parse(a >= 0 ? s.slice(a, b + 1) : s);
}

function shortErr_(txt) {
  try { const j = JSON.parse(txt); return (j.error && (j.error.message || j.error.type)) || txt.slice(0, 200); }
  catch (e) { return String(txt).slice(0, 200); }
}

// ---------- lettura ----------

function readLibri_() {
  const sh = sheet_(SHEET_LIBRI);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, COLS.length).getValues()
    .filter(r => r[0] !== '')
    .map(toBook_);
}

function readRipiani_() {
  const sh = sheet_(SHEET_RIPIANI);
  const last = firstEmptyRow_(sh) - 1;
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 5).getValues()
    .filter(r => r[0] !== '')
    .map(r => ({ codice: String(r[0]).trim().toUpperCase(), stanza: String(r[1]),
                 libreria: String(r[2]), ripiano: String(r[3]), note: String(r[4]) }));
}

function readProprietari_() {
  const sh = sheet_(SHEET_PROPRIETARI);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).trim()).filter(Boolean);
}

// ---------- utilità ----------

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Manca il foglio "' + name + '"');
  return sh;
}

/** Prima riga vuota guardando solo la colonna A (le formule nelle altre colonne non contano). */
function firstEmptyRow_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return 2;
  const colA = sh.getRange(1, 1, last, 1).getValues();
  for (let i = colA.length - 1; i >= 0; i--) {
    if (colA[i][0] !== '') return i + 2;
  }
  return 2;
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}

function nextId_(sh) {
  const last = sh.getLastRow();
  let max = 0;
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 1).getValues().forEach(r => {
      const n = parseInt(String(r[0]).replace(/\D/g, ''), 10);
      if (n > max) max = n;
    });
  }
  return 'L' + String(max + 1).padStart(4, '0');
}

function clean_(book) {
  const out = {};
  COLS.forEach(c => {
    if (book && book[c] !== undefined && c !== 'id' && c !== 'aggiuntoIl') {
      out[c] = String(book[c]).trim().slice(0, 1000);
    }
  });
  if (out.isbn !== undefined) out.isbn = out.isbn.replace(/[^0-9X]/gi, '').toUpperCase();
  if (out.ripiano !== undefined) out.ripiano = out.ripiano.toUpperCase();
  return out;
}

function toRow_(b) {
  return COLS.map(c => (b[c] === undefined || b[c] === null) ? '' : b[c]);
}

function toBook_(r) {
  const b = {};
  COLS.forEach((c, i) => {
    const v = r[i];
    b[c] = (v instanceof Date) ? v.toISOString() : String(v);
  });
  return b;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

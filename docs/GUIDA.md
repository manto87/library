# Libreria di casa: guida all'installazione

Ci sono tre pezzi:

1. **Archivio**: il Google Sheet [Libreria di casa](https://docs.google.com/spreadsheets/d/1nXt6ahOxmeTqr4CFIUtDhvu4nMNe2vhwMvjPbn0bE-o/edit), già creato sul tuo Drive con le schede Libri, Ripiani e Proprietari.
2. **API**: un Apps Script legato al foglio (`apps-script/Code.gs`).
3. **App**: i file nella radice di questo repository, pubblicati su GitHub Pages, da installare sui due iPhone.

Tempo stimato: 20-30 minuti, meglio farlo da PC.

---

## 1. Sistema il foglio

- Nella scheda **Proprietari** sostituisci "Moglie" con il nome di tua moglie e aggiungi i nomi delle figlie se vuoi distinguerle. L'app legge l'elenco da lì.
- Nella scheda **Ripiani** c'è una riga di esempio (`SAL-A1`): cancellala o tienila. I ripiani si possono creare anche dall'app.
- Non cambiare l'ordine delle colonne della scheda **Libri**: lo script scrive le colonne in quella posizione.

## 2. Installa l'Apps Script

1. Apri il foglio e vai su **Estensioni > Apps Script**.
2. Cancella il contenuto di `Codice.gs` e incolla tutto il file `apps-script/Code.gs`. Salva.
3. Dal menu a tendina delle funzioni scegli `setup` e premi **Esegui**.
   - Google chiede l'autorizzazione. Siccome lo script è tuo e non è "verificato", compare un avviso: premi **Avanzate > Vai a ... (non sicuro)** e consenti. Lo script può accedere solo a questo foglio.
4. Apri **Log di esecuzione**: c'è la riga `Chiave API: ...`. Copiala, ti serve dopo.
5. Premi **Esegui il deployment > Nuovo deployment**:
   - tipo: **App web**
   - Esegui come: **Me**
   - Chi ha accesso: **Chiunque**
6. Copia l'**URL dell'app web** (finisce con `/exec`).

"Chiunque" significa che chiunque abbia l'URL può contattare lo script, ma senza la chiave riceve solo un errore. Se un giorno pensi che la chiave sia finita in giro, esegui `rigeneraChiave` e aggiorna l'app sui due telefoni.

Se in futuro modifichi lo script, usa **Gestisci deployment > Modifica (matita) > Versione: Nuova versione**. Così l'URL resta lo stesso. Un "Nuovo deployment" invece crea un URL diverso.

## 3. Indirizzo dell'app

L'app è pubblicata con GitHub Pages da questo repository: **https://manto87.github.io/library/**

Per aggiornarla basta modificare i file nella radice del repository. GitHub Pages ripubblica da solo in uno o due minuti.

## 4. Installa sugli iPhone

1. Apri l'indirizzo in **Safari** (non in Chrome).
2. Premi **Condividi > Aggiungi alla schermata Home**.
3. Apri l'app dall'icona e vai su **Impostazioni**: incolla l'URL `/exec` e la chiave, scrivi il tuo nome e premi **Salva e collega**.

L'app installata e Safari non condividono i dati salvati: la configurazione va fatta **dentro l'app installata**, non nella pagina aperta in Safari.

**Per tua moglie:** nella tua app vai su Impostazioni e premi **Copia codice di configurazione**, poi mandaglielo su WhatsApp. Lei installa l'app come al punto 2, incolla il codice in **Incolla un codice ricevuto**, preme **Applica codice**, scrive il suo nome e preme **Salva e collega**.

## 4b. Lettura dei dorsi e delle copertine (facoltativa)

Con questa funzione fotografi un ripiano e l'app riconosce titoli e autori dai dorsi. Serve anche per i libri il cui ISBN non viene trovato: dalla foto della copertina legge titolo, autore ed editore. Le foto vengono analizzate da un modello di intelligenza artificiale. La chiave del servizio resta nelle proprietà dell'Apps Script e non finisce mai nell'app né su GitHub.

**1. Aggiorna lo script.** Copia di nuovo `apps-script/Code.gs` dal repository e sostituisci tutto il codice in Apps Script. Poi vai su **Esegui il deployment > Gestisci deployment**, premi la matita, scegli **Versione: Nuova versione** e premi **Esegui il deployment**. L'URL `/exec` resta lo stesso.

**2. Scegli il servizio e crea la chiave** (ne basta uno):

- **Google Gemini** (consigliato): vai su https://aistudio.google.com, accedi con il tuo account Google e premi **Get API key > Create API key**. C'è una quota gratuita; per gli utenti europei Google applica comunque le regole sui dati dei servizi a pagamento, quindi le foto non vengono usate per addestrare i modelli. I termini di Google prevedono però che, per app usate da utenti nello Spazio economico europeo, si usino i servizi a pagamento. Se vuoi essere in regola fino in fondo, attiva la fatturazione: con poche centinaia di foto il costo resta di pochi centesimi.
- **Anthropic (Claude)**: vai su https://console.anthropic.com, crea una chiave in **API Keys** e aggiungi del credito: si paga a consumo, pochi centesimi ogni dieci foto. È un account separato dall'abbonamento a Claude.

**3. Inserisci la chiave.** In Apps Script premi l'ingranaggio (**Impostazioni progetto**), scorri fino a **Proprietà script**, premi **Aggiungi proprietà script** e scrivi:
- Proprietà: `GEMINI_API_KEY` (oppure `ANTHROPIC_API_KEY`)
- Valore: la chiave

Salva. Non serve un nuovo deployment: le proprietà vengono lette a ogni richiesta.

**4. Sull'iPhone** chiudi e riapri l'app, poi premi ⟳. Nella schermata Scansiona compare la sezione **Foto del ripiano**.

**Consigli per le foto dei dorsi:**
- 10-20 libri per foto: con un ripiano intero i dorsi sottili diventano troppo piccoli.
- Telefono parallelo al ripiano, foto dritta, buona luce, senza riflessi sulle copertine lucide.
- Controlla sempre l'elenco prima di aggiungere: i libri già in archivio e le letture incerte sono già deselezionati, ma un titolo può essere letto male.
- I libri aggiunti dalle foto dei dorsi non hanno l'ISBN. Puoi completarlo dopo, scansionando il barcode: l'app ti dirà che il libro esiste già.

## 5. Come si usa

1. In **Scansiona** scegli il **ripiano corrente** (oppure **+ Nuovo**: il codice viene proposto da stanza, libreria e ripiano, per esempio `STU-B2`) e il **proprietario**.
2. Premi **Avvia scanner** e inquadra il codice a barre sul retro del libro. Quando lo legge, il telefono fa un bip e l'app cerca i dati su Google Books e poi su Open Library.
   - Se lo scanner continuo fa fatica: tieni il libro a 20-25 cm (gli iPhone recenti non mettono a fuoco più vicino) e usa il cursore **Zoom** quando compare. Con poca luce usa **Torcia**, se il telefono la supporta.
   - **Foto barcode** apre la fotocamera dell'iPhone: scatti una foto al codice e l'app lo legge dalla foto. È più lento ma molto più affidabile.
   - In alternativa puoi **digitare l'ISBN**: sono le 13 cifre stampate sotto il barcode.
3. Controlla i dati e premi **Salva**. Quando i dati sono buoni, attiva **Salva automaticamente se trovato** e scansioni in sequenza senza toccare il telefono.
4. Se il libro è **già in archivio**, l'app te lo dice e ti propone di spostarlo nel ripiano corrente oppure di registrare un'altra copia.
5. Per un libro **senza barcode** premi **Senza barcode**, scrivi titolo o autore e premi **Cerca per titolo**, oppure compila a mano.
6. In **Cerca** trovi i libri per titolo, autore o ISBN (gli accenti non contano) e puoi filtrare per ripiano o proprietario. Tocca un libro per modificarlo (per esempio scrivere "prestato a ..." nelle note) o eliminarlo.
7. In **Ripiani** vedi quanti libri ci sono su ogni ripiano. Toccane uno per vederne l'elenco.

Se manca la rete, i libri vengono salvati sul telefono e inviati al foglio appena torna la connessione. Il numero rosso in alto indica quante modifiche sono in attesa. ⟳ aggiorna l'elenco con quello che ha inserito l'altra persona.

## Limiti da sapere

- **Libri senza dati online.** Google Books copre bene l'editoria italiana recente, ma non tutta. Se hai attivato la lettura delle foto, usa **Leggi i dati dalla foto della copertina**; altrimenti scrivi titolo e autore a mano.
- **Libri vecchi senza ISBN** (più o meno prima degli anni '70) non hanno barcode: per quelli usa la foto dei dorsi.
- **Barcode diversi dall'ISBN** (riviste, prezzi, codici del negozio) vengono scartati con un avviso.
- **Permesso fotocamera.** Nelle app aggiunte alla schermata Home, iOS a volte richiede il permesso della fotocamera a ogni apertura. È un comportamento di iOS, non dell'app.
- **Ricerche su Google Books senza chiave API.** Esiste un limite giornaliero di richieste. Per 500-600 libri, distribuiti su più sessioni, non dovrebbe essere un problema.
- **Modifiche fatte a mano nel foglio** vanno bene (correggere un titolo, spostare un ripiano). Evita solo di cambiare la colonna **ID**.

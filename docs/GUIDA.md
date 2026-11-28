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

- **Libri senza dati online.** Google Books copre bene l'editoria italiana recente, ma non tutta. Per edizioni vecchie o piccoli editori capiterà di dover scrivere titolo e autore a mano.
- **Libri vecchi senza ISBN** (più o meno prima degli anni '70) non hanno barcode. Per quelli è più veloce fotografare il ripiano e mandarmi la foto: ti preparo le righe da incollare nel foglio.
- **Barcode diversi dall'ISBN** (riviste, prezzi, codici del negozio) vengono scartati con un avviso.
- **Permesso fotocamera.** Nelle app aggiunte alla schermata Home, iOS a volte richiede il permesso della fotocamera a ogni apertura. È un comportamento di iOS, non dell'app.
- **Ricerche su Google Books senza chiave API.** Esiste un limite giornaliero di richieste. Per 500-600 libri, distribuiti su più sessioni, non dovrebbe essere un problema.
- **Modifiche fatte a mano nel foglio** vanno bene (correggere un titolo, spostare un ripiano). Evita solo di cambiare la colonna **ID**.

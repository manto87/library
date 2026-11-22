# Libreria di casa

Web app installabile su iPhone per catalogare i libri di casa: si scansiona il barcode, si indica il ripiano e i dati finiscono in un Google Sheet su Drive.

- App: https://manto87.github.io/library/
- API: `apps-script/Code.gs` (Apps Script legato al foglio)
- Installazione e uso: [docs/GUIDA.md](docs/GUIDA.md)

Il repository non contiene dati né la chiave API: la chiave si inserisce nelle impostazioni dell'app su ogni telefono.

Scanner barcode: [html5-qrcode](https://github.com/mebjas/html5-qrcode) (Apache 2.0), in `vendor/`.

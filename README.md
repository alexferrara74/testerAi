# testerAi

Microservizio (BE Node + FE web, **zero dipendenze**) che analizza un branch git rispetto al branch da cui è stato staccato: vulnerabilità, errori, regressioni, elenco completo delle modifiche, report e checklist.

```bash
npm start            # http://127.0.0.1:4377  (PORT / HOST per cambiare)
npm test
```

## Flusso
1. **Analisi** → "Sfoglia…" per scegliere la cartella del repo, scegli branch e base (la base è dedotta: il branch con merge-base più vicino).
2. Opzionale: carica documenti (requisiti/linee guida) o incolla regole.
3. **Report**: riepilogo, checklist (con spunte salvate), ogni file modificato con righe +/- rispetto alla base, commit, segnalazioni per categoria; export Markdown.
4. **Configurazione AI**: provider (OpenAI-compatibile = Copilot/Azure/gateway aziendale, Anthropic, Ollama), URL, modello, key, header auth/extra, api-version e budget token. Test connessione incluso. La key può essere passata via `TESTERAI_API_KEY`.

## Analisi guidata dal documento (poche centinaia di token)
Carichi un **documento di analisi** (`.md`, `.txt`, **`.pdf`**: requisiti, linee guida, ADR) e/o scrivi nel box *«Informazioni aggiuntive»* cosa ti aspetti e cosa è critico. In locale (0 token):
1. il documento viene ridotto a **regole numerate** (`R1…Rn`: elenchi puntati, frasi con «deve / vietato / must / never», criteri di accettazione) — il PDF è letto senza librerie (testo semplice; per scansioni/font incorporati esporta in `.md`/`.txt`; l'anteprima in pagina mostra subito cosa è stato estratto);
2. le modifiche rischiose (con il percorso fino all'endpoint) diventano **una riga ciascuna**;
3. ogni modifica viene collegata alle sole regole pertinenti (ranking per parole, tag e nomi).

Poi parte **UNA sola chiamata** con `BRIEF` + `RULES` pertinenti + `CHANGES`; l'AI risponde con un JSON minimo, elencando **solo ciò che non è ok** (`risk` / `viol` = viola la regola Rn / `unsure`), citando la regola. Può chiedere contesto per **una** modifica già inviata (pacchetto a contesto chiuso, un solo approfondimento). Esempio reale di prompt: ~85 token di input + prompt di sistema ~60 + risposta ≤80 → circa 200–300 token per analisi (default: max 500/analisi, 2 chiamate). Una violazione diventa la segnalazione `DOC-RULE`; ogni voce di Revisione mostra il verdetto e le regole citate. Strategia alternativa «dettagliata» (impatto + triage, più chiamate) in Configurazione. Il documento non viene mai inviato per intero (opzione per non inviare nemmeno regole e note: «Consenti di inviare…» nella sezione Privacy).

## Collegare l'AI (Configurazione → Preset rapido)
- **GitHub Copilot** (SDK ufficiale [`@microsoft/copilot-sdk`](https://github.com/microsoft/copilot-sdk)): Copilot non ha API key. Nel FE scegli il preset *GitHub Copilot*, inserisci il **token GitHub** (OAuth `gho_`/`ghu_` o PAT fine-grained `github_pat_` di un account con licenza Copilot; i `ghp_` classici non sono supportati dall'SDK) e premi «Carica modelli». **Tutti i dati di accesso si inseriscono dal FE**: l'SDK è avviato con `useLoggedInUser:false`, quindi nessun login Copilot/`gh` del PC né variabile d'ambiente (`GH_TOKEN`…) viene usata o letta. L'SDK è una dipendenza opzionale: `npm install` la installa solo con **Node ≥ 20.19 oppure ≥ 22.12** (con Node 18 npm la salta *senza errori*: `npm run doctor` lo segnala; con nvm: `nvm install 22 && nvm use 22`); se manca o non si carica il FE mostra l'errore reale e i percorsi controllati (stesso report da terminale: `npm run doctor`).
  - **Contesto chiuso, nessuno strumento**: l'SDK è un runtime d'agente, quindi viene avviato in `mode:"empty"` con `tools.availableTools=[]`, permessi sempre negati, system message **sostituito**, nessuna skill/estensione/istruzione/memoria e come cartella di lavoro una directory vuota in `~/.testerai/copilot`. L'agente non può leggere file né eseguire comandi: vede solo il prompt compatto costruito dal tool.
  - **Rete**: le richieste del livello-modello passano da un filtro (solo `*.githubcopilot.com`/`*.github.com`) e vengono registrate; il proxy aziendale configurato è passato all'SDK. Limite onesto: autenticazione e telemetria interna dell'SDK non sono intercettabili dal tool (il guard di rete centrale non si applica a questo provider); se serve la garanzia assoluta usa un modello locale/offline.
  - **Token**: il conteggio usa i token reali riportati dall'SDK (`assistant.usage`), che includono l'overhead dell'agente; il prompt di sistema sostituito lo minimizza.
- **GitHub Models** (ufficiale): preset OpenAI-compatibile con un PAT con permesso `models:read`.
- Azure OpenAI, OpenAI, Anthropic Claude, Ollama/locale, qualsiasi gateway OpenAI-compatibile.
- Il guard di rete consente solo gli host del provider scelto (per Copilot vedi sopra: filtro sul livello-modello dell'SDK).

### Rete aziendale: proxy, certificati, «fetch failed»
Il tool usa un proprio trasporto di rete (non `fetch`, che ignora i proxy e nasconde la causa). Supporta **proxy HTTP/HTTPS con tunnel CONNECT** (campo «Proxy aziendale» oppure `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` dell'ambiente) e un **file CA aziendale** (campo «File CA» o `NODE_EXTRA_CA_CERTS`) quando la rete ispeziona TLS; la verifica dei certificati non viene mai disattivata. Il pulsante **Test connessione** fa una diagnostica a passi (token → scambio con GitHub → chiamata al modello) e mostra l'errore reale con un suggerimento (DNS, firewall/proxy, certificato, licenza). Nota: leggere il token Copilot dal PC è un'operazione su file locale, mentre scambio token e chiamata richiedono rete verso GitHub: sono due cose distinte.

### Scelta del modello
Dopo aver inserito URL e chiave premi **«Carica modelli»**: il tool salva i parametri e interroga il provider (Copilot `/models`, OpenAI-compatibili `/models`, GitHub Models `catalog/models`, Anthropic `/v1/models`, Ollama `/api/tags`, Azure `deployments`) e ti mostra l'elenco da cui **scegliere**. Costo: 0 token. Se il provider non espone l'elenco (o non hai permessi) compare il campo manuale con il motivo.

## Budget token: 2000 al MESE
Il limite è un **contatore mensile persistente** (`~/.testerai/usage.json`, si azzera a inizio mese) mostrato in alto nel FE. Ogni chiamata viene dimensionata sul residuo e **non parte** se non ci sta; i token contati sono quelli reali del provider (stima se assenti).
- Default: mese 2000 · per analisi 400 · per chiamata 600 · output 40 · max 3 chiamate · documenti 60 (tutto modificabile da FE, incluso il consumo del mese: aggiorna o azzera).
- **La parte pesante è a 0 token**: regole statiche, simboli rimossi/cambiati, diff, checklist, report. L'AI è solo un filtro finale.
- All'AI **non** vanno i casi certi (chiavi, conflitti, file `.env`): solo ambigui (SQL concat, XSS, exec…), regressioni e pochi hunk rischiosi, come `id|file:riga|codice` (≤90 caratteri).
- Prompt di sistema ~40 token; risposta forzata a `{"b":[ids],"f":[ids],"a":[[file,da,a]]}` (solo id, niente motivazioni).
- **Domande**: il modello può chiedere un contesto (`a`): riceve max 20 righe e solo se la quota residua lo consente.
- **Documenti**: si inviano solo i paragrafi pertinenti, entro `docTokens`.
- **Cache** su disco: stessa richiesta = 0 token. Il test di connessione costa ~15 token e viene contato.
- Disattiva "Usa AI" per un'analisi completamente gratuita.

## Logica: solo i commit, con la baseline scelta da te
- **Baseline di confronto**: la scegli tu (branch, oppure un tag/commit scritto a mano). Il tool non decide al posto tuo: il branch dedotto è solo un suggerimento.
- **Si analizzano solo i commit** del branch dopo il punto di stacco dalla baseline (`git merge-base`). Le modifiche locali non committate sono escluse di default (opzione in Configurazione per includerle). Questo riduce codice, tempo e token.
- **Ogni commit è confrontato con il suo stato precedente (il genitore)**: per ogni funzione toccata vedi *com'era prima* e *com'è ora*, se il codice **esisteva già** (rischio regressione) o è **nuovo** (rischio errori), una **spiegazione in italiano** di cosa fa la modifica e quali effetti ha (generata in locale, 0 token) e, con un clic, una **spiegazione AI** a contesto chiuso (solo su tua richiesta; limite per spiegazione configurabile in Configurazione → «Max per spiegazione AI», default 400, sempre entro la quota mensile). Per le modifiche su codice esistente il tool risale fino agli endpoint (vedi sotto).
- **Confermi o rigetti** ogni modifica («Confermo» / «Rigetto / da fixare»); le decisioni sopravvivono alle ri-analisi.
- **Errori e warning**: ogni segnalazione ha un livello. *Errore* = sintassi (`node --check`, JSON, Python `ast`, `bash -n`: solo parsing, mai esecuzione; segnalati solo se introdotti dal commit), logica certa (assegnazione in condizione, confronto con NaN, divisione per zero, codice irraggiungibile…), **violazione del documento** (frasi come «vietato usare `eval`» diventano controlli automatici sul codice aggiunto; più le violazioni rilevate dall'AI) e problemi gravi di sicurezza. *Warning* = da valutare (off-by-one, forEach async, rischi dell'AI…). Il documento di analisi e il prompt «Cosa andava fatto» guidano l'AI e i controlli.

## Cosa viene analizzato (e cosa no)
Solo i **commit del branch** (dal punto di stacco dal branch base) e le **modifiche locali non committate** («in pancia»: staged, unstaged e file nuovi, come voce `locale`, solo se sei sul branch analizzato). Il resto del codice non viene analizzato né inviato all'AI: viene solo *interrogato localmente* (`git grep`) per capire chi usa ciò che hai toccato; all'AI arriva soltanto il piccolo perimetro descritto qui sotto.

## Limiti di token: minimi e coerenza
Il pannello **non accetta valori sotto il minimo** con cui l'AI riesce a partire (circa 300 token per analisi/chiamata con output 80; ≥300 per una spiegazione; output 40–190): il valore viene portato al minimo e segnalato, e il minimo è scritto accanto a ogni campo. La catena *mese ≥ analisi ≥ chiamata* resta coerente: **vince il campo che modifichi** (es. alzi «Max per chiamata» → «Max per analisi» si alza di conseguenza; abbassi «Max per analisi» → «Max per chiamata» si adegua), con un avviso che elenca cosa è cambiato.

## Riferimento e commit: cosa è una regressione
- Il **riferimento** è la baseline che scegli, non il commit precedente. **Regressione** = si altera codice che *esisteva nel riferimento*. Se in un commit aggiungi un `if` e in uno successivo lo togli, o se il metodo è **nuovo in questo branch**, non viene segnalata nessuna regressione: per il codice nuovo conta lo stato finale e l'AI cerca solo errori reali (accesso a null/undefined, logica sbagliata), non controlli mancanti.
- Le modifiche poi riscritte o annullate da un commit successivo non vengono inviate all'AI. Per ogni commit, nella scheda Commit e in Revisione, vedi cosa ha valutato l'AI («3/3 modifiche valutate», «nulla da valutare: riscritto da commit successivi», «fuori budget»…).

## Come ragiona l'AI (riassunto)
1. **Poche centinaia di token**, guidata solo da ciò che scrivi («Cosa andava fatto») e dal documento: una chiamata compatta con le sole regole pertinenti.
2. **Commit per commit**: il prompt raggruppa le modifiche per commit (`@hash oggetto`) e l'AI le giudica rispetto all'intento del commit e al prompt; una voce per commit e per funzione.
3. **Modifica di codice esistente → solo il metodo e i suoi chiamanti**: per ogni voce vede la riga prima/dopo e fino a 3 chiamanti diretti con la riga di chiamata (`^chiamante: chiamata`); se chiede approfondimenti riceve il pacchetto del metodo (prima/dopo) e dei chiamanti diretti. I metodi *richiamati* dal metodo modificato non vengono inviati (opzione in Configurazione). Nient'altro del codice lascia il PC.

## Impatto fino all'endpoint
Per ogni modifica fatta in un punto **già esistente** il tool trova la funzione che la contiene, risale i chiamanti (fino a `maxDepth` livelli) e si ferma agli **endpoint**: route Express/Fastify/Koa, Flask/FastAPI, Spring, NestJS, Go (gin/net/http), file-route Next.js, eventi e job pianificati. Per ciascuno mostra la catena `funzione → … → POST /login`, i **chiamanti che il tuo branch non ha toccato** (rischio regressione), i test che nominano la funzione, e un livello di rischio che combina il tipo di modifica (controllo rimosso, operatore cambiato…) con quanti endpoint raggiunge. Le modifiche gravi che arrivano a un endpoint diventano segnalazioni `REG-IMPACT` (e voce di checklist). 
**Revisione AI a contesto chiuso.** Se l'AI è attiva, per le modifiche più rischiose il tool costruisce un *pacchetto* e basta: la funzione modificata (diff + corpo), le firme dei metodi che chiama, i chiamanti diretti (riga di chiamata) e la catena fino all'endpoint, tagliato per stare nel budget residuo. L'AI non ha strumenti e non vede il repository: risponde `{"v":"ok|risk|unsure","why":…}`. Può chiedere **un solo simbolo, e solo uno presente nel pacchetto** (un callee o un chiamante): il tool risponde con il corpo di quella funzione (max 25 righe); qualsiasi altra richiesta viene ignorata. Con «solo metadati» (`sendCode=false`) il pacchetto contiene solo nomi, percorso ed etichette: nessun codice. Il verdetto diventa `ok` (segnalazione declassata), `risk` (confermata) o `incerto`. Il costo rientra nelle stesse quote mensile/per analisi: una modifica pesa circa 150–300 token, quindi con 2000/mese conviene alzare «Max per analisi» a ~800 se vuoi più di un pacchetto per analisi.

Limiti: analisi testuale, non risolve dispatch dinamico/DI/riflessione né il prefisso con cui un router è montato; i nomi troppo generici (`get`, `run`…) fanno risalita parziale (segnalato).

## Revisione riga per riga (checklist decisionale, 0 token)
Ogni hunk di ogni commit diventa una voce della scheda **Revisione**, classificata staticamente:
- **Logica inserita**: nuove condizioni, cicli, asincronia, gestione errori, I/O, accesso ai dati, sicurezza/autorizzazione, input non fidato, soglie/config, nuove funzioni.
- **Possibili regressioni**: controllo/validazione rimosso, gestione errori o controlli di accesso rimossi, `await` o rilascio risorse tolti, operatore/soglia modificati (`<`→`<=`, `&&`→`||`), test indeboliti o saltati, blocchi eliminati, file/test cancellati.
- **Livello**: *Problema* (da fixare o accettare esplicitamente), *Da verificare*, *Banale* (solo commenti/formattazione/riordino import).

Per ogni voce scegli **«Sono consapevole»** oppure **«Da fixare»** (nel codice). Poi committa il fix e premi **«Ri-analizza»**: le decisioni sono salvate per *contenuto* (non per commit/riga, quindi sopravvivono a rebase e ri-analisi); le voci «da fixare» che non risultano più nel branch finiscono tra i **fix verificati**; le modifiche riscritte o annullate in un commit successivo sono escluse dalle decisioni. «Tutto ok» per commit e «Banali → consapevole» accelerano la revisione; l'elenco «Da fixare» si copia come TODO e compare nell'export Markdown. La checklist ha la voce *Revisione di ogni modifica* che diventa verde solo quando tutto è deciso e nessun problema è bloccante.

## Verifica CVE delle dipendenze (0 token)
Confronta manifest e lockfile tra base e branch (`package.json`+`package-lock.json`, `requirements.txt` con versioni `==`, `go.mod`) e interroga [OSV.dev](https://osv.dev) **solo per le dipendenze aggiunte o cambiate**. Per ogni CVE: gravità, versione che la corregge, voce in checklist e tabella nel report. Cache su disco (default 24h) per limitare le chiamate di rete. In azienda l'URL è modificabile da FE (mirror/proxy interno di OSV); se la rete non è raggiungibile l'analisi prosegue e la voce risulta "non verificata". Senza lockfile le versioni `^x.y` sono valutate sul valore minimo del range (segnalato).

## Privacy: il codice non esce dal PC
- **Un solo punto di uscita** (`src/privacy.js`): ogni richiesta di rete passa da `guardedFetch`, che consente **solo** l'host dell'AI che configuri tu (e, se la abiliti, quello di OSV per le CVE: solo nome+versione dei pacchetti). Qualsiasi altro host, redirect o http verso host non locali è bloccato e registrato.
- **Modalità offline**: blocca tutto; l'analisi è comunque completa (0 token).
- **Segreti oscurati prima dell'invio** all'AI (chiavi, token, password, Bearer, email, IP, blob lunghi). Opzione `sendCode=false`: all'AI arrivano solo nome file e tipo di segnalazione, mai righe di codice.
- **CVE disattivata di default** (opt-in).
- **Registro** delle connessioni in uscita (host, scopo, byte, mai contenuto) visibile in Configurazione.
- **Dati fuori dal repo**: report, cache, quote e chiavi in `~/.testerai` (0600/0700), non nella cartella del progetto né in quella analizzata. Nessun telemetry, nessuna CDN: il FE è tutto locale.
- **git** viene eseguito con protocolli remoti disabilitati (nessun fetch/push); il server accetta solo Host locali (anti DNS-rebinding).
- Nota: i **documenti di contesto** che carichi, e i frammenti selezionati, vanno all'AI che hai configurato: sono sotto il tuo controllo.

## Sicurezza
Ascolta solo su 127.0.0.1, controllo Origin sulle API, `execFile` senza shell, ref git validati. La config è in `data/config.json` (0600, ignorata da git).

## Estensioni previste
Webhook/CI, regole per linguaggio.

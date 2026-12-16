# App Store Connect: Texte für Finclue 1.0.1

Stand 14. Dezember 2026, passend zur App im neuen Design. Gegenüber 1.0.0 nennt die Beschreibung die Finclue AI nicht mehr (Grund unten bei den Datenschutz-Angaben). Alles zum Kopieren. Die Zeichenzahlen sind Apples harte Grenzen.

---

## App-Name (max. 30)

```
Finclue
```

7 Zeichen. Kurz ist gut: Der Name steht unter dem Icon und wird sonst abgeschnitten.

---

## Untertitel (max. 30)

Erste Wahl:

```
Aktienanalyse & Depot-Tracker
```

29 Zeichen.

Alternativen:

```
Depot, Aktien & Smart Money
```

27 Zeichen, stellt die Superinvestoren nach vorn.

```
Aktien, Dividenden, Depot
```

25 Zeichen, für Dividendenanleger.

Der Untertitel wird von der Suche erfasst. Wörter, die hier stehen, brauchst du nicht in den Keywords.

---

## Keywords (max. 100, mit Komma getrennt, ohne Leerzeichen)

```
aktien,börse,depot,dividende,portfolio,etf,buffett,13f,analyse,kurse,finanzen,watchlist,screener
```

96 Zeichen.

Bewusst nicht enthalten: "Finclue", "Aktienanalyse", "Tracker". Sie stehen schon in Name und Untertitel und werden getrennt erfasst.

---

## Werbetext (max. 170)

Lässt sich ohne neue Prüfung ändern, gut für Ankündigungen.

```
Sieh, was Buffett, Ackman und 100 weitere Superinvestoren kaufen. Dein Depot als Stadt: mit Wertverlauf, Dividenden und Rendite in Euro.
```

136 Zeichen.

---

## Beschreibung (max. 4000)

```
Sieh, was Warren Buffett, Bill Ackman und 100 weitere Superinvestoren kaufen und verkaufen. Behalte dein Depot im Blick. Und finde heraus, was hinter einer Aktie wirklich steckt.

SUPERINVESTOREN UND KONGRESS
Die Depots der bekanntesten Investoren der Welt, direkt aus den 13F-Meldungen an die US-Börsenaufsicht. Jedes Depot als Stadt: Je größer die Position, desto höher das Haus. Sieh, wer neu einsteigt, aufstockt oder verkauft und welche Aktien bei den Profis am häufigsten liegen. Dazu die gemeldeten Wertpapiergeschäfte von US-Kongressabgeordneten.

DEIN DEPOT
Trag deine Käufe ein und sieh Wert, Gewinn und Rendite in Euro. Der Wertverlauf zeigt dein Depot im Vergleich mit den großen Indizes, dazu Sektoren, Klumpenrisiko und realisierte Gewinne. Mehrere Depots lassen sich einzeln oder gemeinsam auswerten. Depots aus deinem Finclue-Konto sind nach der Anmeldung sofort da.

DIVIDENDEN
Wann kommt wie viel? Finclue zeigt anstehende Zahlungen mit Zahltag, deine erwarteten Einnahmen im Jahr und die Rendite deines Depots.

JEDE AKTIE IM DETAIL
Kurs und Chart, Gewinn- und Verlustrechnung, Bilanz und Cashflow über viele Jahre. Dazu Bewertung, Schätzungen der Analysten, Quartalszahlen, Dividenden, Insidergeschäfte und die Superinvestoren, die die Aktie halten.

WATCHLIST, SCREENER, KALENDER
Beobachte deine Kandidaten, finde neue nach Sektor, Börsenwert, Bewertung oder Dividendenrendite und sieh, wann die nächsten Quartalszahlen anstehen.

NACHRICHTEN UND BENACHRICHTIGUNGEN
Meldungen und Analysten-Einstufungen zu großen Aktien. Auf Wunsch meldet sich Finclue, wenn eine Aktie deiner Watchlist deutlich fällt, wenn Quartalszahlen anstehen, wenn Analysten ihre Einstufung ändern oder wenn ein Superinvestor eine neue Meldung abgibt.

Finclue ist kostenlos nutzbar. Einzelne Funktionen sind Finclue Premium vorbehalten: die Zusammenfassungen von Telefonkonferenzen und die Depot-Analyse.

Finclue ist ein Informationsangebot und keine Anlageberatung. Kurse und Kennzahlen können verzögert oder fehlerhaft sein. Wertpapiere schwanken im Kurs, Verluste bis zum Totalverlust sind möglich. Anlageentscheidungen triffst du selbst.
```

2.136 Zeichen, bewusst unter der Grenze. Sichtbar sind nur die ersten zwei bis drei Zeilen, bevor jemand "mehr" tippt. Alles Wichtige steht deshalb vorn.

**Zur Premium-Zeile:** Sie sagt ehrlich, dass es kostenpflichtige Funktionen gibt, nennt aber weder Preis noch Kaufweg. Ein Hinweis wie "auf finclue.de erhältlich" wäre ein Verstoß gegen Richtlinie 3.1.1, auch in den Store-Angaben und nicht nur in der App.

**Zum Import:** Der Import aus Broker-Dateien ist eine Funktion der Website. Die App hat ihn nicht, deshalb steht er nicht in der Beschreibung. Apple prüft, ob die Beschreibung zur App passt (Richtlinie 2.3.1).

**Zu "Echtzeit":** Das Wort fehlt absichtlich. Die Kurse können verzögert sein.

---

## Neue Funktionen (Versionshinweise)

Für 1.0.1:

```
Neu: Nach der Registrierung in der App bekommst du eine Mail, mit der du deine E-Mail-Adresse bestätigen kannst.

Verbessert: Analysten-Einstufungen in den Nachrichten zeigen den Tag (heute, gestern) statt einer Stundenangabe.
```

Beides ist seit Build 40 dazugekommen: die Bestätigungsmail in `app/(auth)/signup.tsx`, die Tagesangabe in `app/(tabs)/news.tsx`.

Für die Erstveröffentlichung (1.0.0):

```
Die erste Version von Finclue für das iPhone.
```

---

## Weitere Pflichtfelder

| Feld | Wert |
|---|---|
| Kategorie (primär) | Finanzen |
| Kategorie (sekundär) | Wirtschaft |
| Support-URL | `https://finclue.de` |
| Marketing-URL | `https://finclue.de` |
| Datenschutz-URL | `https://finclue.de/privacy` |
| Copyright | `2026 Visar Curraj` |

**Altersfreigabe:** überall "Nein", bis auf die Frage nach uneingeschränktem Webzugriff. Die App zeigt Nachrichtenartikel in einer eingebetteten Webansicht, in der man Links folgen kann. Das ist ehrlicherweise ein "Ja" und führt zu einer höheren Altersstufe. Bei Finanz-Apps ist das üblich.

**Verschlüsselung:** In der App ist hinterlegt, dass sie nur die übliche Transportverschlüsselung nutzt (`ITSAppUsesNonExemptEncryption: false`). Die Frage dazu entfällt damit.

---

## Datenschutz-Angaben (App Privacy)

In App Store Connect unter "App-Datenschutz". Die App verfolgt niemanden über Apps hinweg: bei "Tracking" überall Nein.

| Datenart | Was genau | Zweck | Mit dem Konto verknüpft |
|---|---|---|---|
| Kontaktdaten: E-Mail-Adresse | Anmeldung | App-Funktionalität | Ja |
| Kontaktdaten: Name | Vor- und Nachname im Profil, freiwillig | App-Funktionalität | Ja |
| Finanzdaten: Sonstige Finanzdaten | Depots, Positionen und Buchungen, die man selbst einträgt | App-Funktionalität | Ja |
| Kennungen: Benutzer-ID | Konto-Kennung | App-Funktionalität | Ja |
| Kennungen: Geräte-ID | Kennung für Push-Benachrichtigungen | App-Funktionalität | Ja |
| Benutzerinhalte: Sonstige Benutzerinhalte | Fragen an Finclue AI, Watchlist | App-Funktionalität | Ja |

Nicht erhoben: Standort, Kontakte, Fotos, Zahlungsdaten, Browserverlauf, Werbedaten.

**Absturzberichte:** Der Baustein dafür ist eingebaut, aber ohne Schlüssel abgeschaltet. Solange das so bleibt, gibt es keine Diagnosedaten. Wird er später eingeschaltet, kommt "Diagnose: Absturzdaten" dazu, verknüpft mit der Benutzer-ID.

**Finclue AI und Depot-Analyse:** Apple verlangt seit Ende 2025, dass Apps offenlegen und vorher fragen, wenn persönliche Daten an einen KI-Anbieter gehen (Richtlinie 5.1.2). Die App tut das an beiden Stellen:

- Finclue AI nennt unter dem Eingabefeld den Empfänger (Anthropic, auch in den USA) und liest das Depot erst nach einer eigenen Einwilligung, die sich jederzeit ausschalten lässt.
- Die Depot-Analyse nennt vor dem Start, dass Kürzel, Stückzahl und Wert der Positionen an OpenAI gehen.

**Finclue AI in der App:** Die App nutzt die neue Finclue AI der Website. Solange sie nur für einzelne Konten offen ist (`AI_BETA_ALLOWLIST`), sehen alle anderen den Menüpunkt nicht. Deshalb steht sie seit 1.0.1 nicht mehr in der Beschreibung, und die Premium-Zeile nennt kein Fragen-Kontingent mehr. Das Demo-Konto bleibt eingetragen. Der Prüfer sieht die Funktion also weiterhin; der Absatz dazu in den Notizen an den Prüfer sollte deshalb bleiben.

Wird die Beta für alle geöffnet (`*`), kommt mit der nächsten Version dieser Abschnitt zurück in die Beschreibung, vor NACHRICHTEN UND BENACHRICHTIGUNGEN:

```
FINCLUE AI
Stell deine Frage zu Aktien, Märkten, ETFs, Superinvestoren oder deinem Depot. Die Antwort kommt aus den Daten von Finclue, mit Grafik, Quelle und einer Prüfung jeder genannten Zahl.
```

Und die Premium-Zeile endet dann wieder mit: "die Zusammenfassungen von Telefonkonferenzen, die Depot-Analyse und ein größeres Kontingent an Fragen bei Finclue AI."

---

## Angaben für die Prüfung

**Wichtig:** Ohne Demo-Konto mit gefülltem Depot sieht der Prüfer eine leere App. Das ist ein häufiger Ablehnungsgrund.

```
Anmeldedaten erforderlich: Ja
Benutzername: <Demo-E-Mail>
Passwort: <Demo-Passwort>
```

Notizen an den Prüfer (englisch, weil das Prüfteam englisch liest):

```
The demo account contains a sample portfolio so that all features are visible.

The app is free to use. It contains no in-app purchases and offers no way to
buy anything. A few analysis features are reserved for accounts that already
have Premium access; the demo account has this access.

Account deletion: open the menu (top left), choose "Profil und Einstellungen",
scroll to the bottom and tap "Konto löschen". The account and all its data are
deleted immediately.

Market and fundamental data come from licensed providers. The app provides
information only and no investment advice.
```

Der Hinweis auf den Löschweg spart erfahrungsgemäß eine Rückfrage: Der Prüfer sucht ihn und findet ihn nicht sofort, weil er hinter dem Seitenmenü liegt.

---

## Screenshots

Nötig ist ein Satz für 6,9 Zoll (1320 × 2868). Apple verkleinert ihn für die anderen Größen. Drei bis zehn Bilder.

Sechs Bilder liegen fertig in `mobile/store-screenshots/6.9-zoll/` (der Ordner wird nicht eingecheckt):

1. `01-depot.png`: Depot mit Wert, Rendite und Wertverlauf
2. `02-allokation.png`: die Allokation als Stadt
3. `03-investor.png`: Warren Buffett mit Stadt und größten Positionen
4. `04-aktie.png`: Aktienseite mit Chart und Kennzahlen
5. `05-finclue-ai.png`: Finclue AI mit Grafik
6. `06-investoren.png`: Investoren-Übersicht mit der Stadt der meistgehaltenen Aktien und der Aktivitätsliste

**Offen für 1.0.1:** Bild 5 zeigt die Finclue AI, die normale Konten derzeit nicht sehen. Zur Beschreibung ohne Finclue AI passt es nicht mehr. Entweder weglassen (fünf Bilder genügen) oder durch ein anderes ersetzen, etwa Watchlist oder Dividenden.

Die Bilder zeigen das Beispieldepot und öffentliche Daten, keine eigenen Positionen. Aufgenommen sind sie auf dem iPhone 17 Pro (1206 × 2622) und um 9 % auf das Pflichtformat vergrößert; das Seitenverhältnis ist dasselbe. Wer sie ganz scharf will, nimmt sie auf einem iPhone 17 Pro Max neu auf.

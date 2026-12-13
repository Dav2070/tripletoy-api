# tripletoy-api

GraphQL API für den Marktplatz für gebrauchte Spielzeuge (Apollo Server, Express, Prisma/PostgreSQL, Redis, dav-js).

## Setup

```bash
cp .env.example .env   # Werte eintragen
npm install
npx prisma db push     # Schema in die Datenbank übertragen
npm run dev
```

## Beispielquery

```graphql
query {
	listToys(limit: 10) {
		total
		items {
			uuid
			title
			price
		}
	}
}
```

## Eigene Spielzeuge

Erfordert den `Authorization`-Header. Liefert nur die Spielzeuge des angemeldeten Users.

```graphql
query {
	listMyToys(limit: 24) {
		total
		items {
			uuid
			title
		}
	}
}
```

## Profil

Geburtsdatum, Beschreibung, Telefonnummer und Adresse sind optional (Geburtsdatum `YYYY-MM-DD`, nicht in der Zukunft und höchstens 120 Jahre her, das Alter wird daraus berechnet; Beschreibung höchstens 1000 Zeichen, jedes Adressfeld höchstens 100 Zeichen). Die Adresse ist nur über `retrieveMyProfile` für den Nutzer selbst abrufbar. Beim Speichern ersetzen die übergebenen Werte die bisherigen, ohne Wert wird das Feld geleert.

```graphql
mutation {
	updateMyProfile(
		birthDate: "2016-05-24"
		description: "Sammelt Lego"
		phone: "+49 170 1234567"
		address: {
			name: "Max Mustermann"
			line1: "Musterweg 1"
			postalCode: "10115"
			city: "Berlin"
			country: "Deutschland"
		}
	) {
		age
		description
	}
}

query {
	retrieveMyProfile {
		age
		birthDate
		description
		phone
		address {
			name
			line1
			line2
			postalCode
			city
			country
		}
	}
}
```

Verkaufte Spielzeuge erscheinen noch sieben Tage nach dem Verkauf in `listToys` (hinter den unverkauften), danach nicht mehr. Der Verkäufer sieht sie weiter in `listMyToys` (mit `sold: true`), der Käufer in `listMyPurchases`. Über die UUID bleiben sie abrufbar, `Toy.bought` zeigt dem Käufer, dass er das Spielzeug gekauft hat.

```graphql
query {
	listMyPurchases(limit: 24) {
		total
		items {
			uuid
			title
		}
	}
}
```

## Übersicht

`retrieveMyToyStats` (mit Login) zählt die aktiven und verkauften Spielzeuge des Nutzers sowie seine Käufe und die gesammelten Coins.

Coins gibt es für jede bezahlte Bestellung: 15 für den Käufer, 10 für den Verkäufer und 100 für jede bezahlte Zeichnung (`coinsPerPurchase`, `coinsPerSale` und `coinsPerDrawing` in `src/constants.ts`). Der Stand wird aus den gespeicherten Bestellungen berechnet, es gibt keine eigene Tabelle. Ändert man die Werte, ändern sich die Stände rückwirkend.

```graphql
query {
	retrieveMyToyStats {
		active
		sold
		bought
		coins
	}
}
```

## Karte

`listToyLocations` liefert die ungefähre Position der Spielzeuge, die zum Verkauf stehen (höchstens 500). Die Position kommt aus der Adresse des Verkäufers: Beim Speichern der Adresse wird nur **Postleitzahl, Ort und Land** (nicht die Straße) an den Geocoder geschickt (`GEOCODER_URL`, standardmäßig OpenStreetMap Nominatim, `GEOCODER_USER_AGENT` sollte einen Kontakt enthalten). Die Koordinaten werden auf zwei Nachkommastellen (ca. 1 km) gerundet im Profil gespeichert. Spielzeuge von Verkäufern ohne Position erscheinen nicht auf der Karte, und wenn der Geocoder nicht erreichbar ist, wird die Adresse trotzdem gespeichert.

```graphql
query {
	listToyLocations {
		uuid
		title
		price
		latitude
		longitude
	}
}
```

## Nach Entfernung sortieren

`listToys` kann mit `latitude` und `longitude` aufgerufen werden. Dann sind die Spielzeuge nach der Luftlinie zur ungefähren Position des Verkäufers sortiert (Spielzeuge ohne Position und verkaufte kommen zuletzt), und `Toy.distance` enthält die Entfernung in Kilometern. Der Standort wird nur für die Abfrage verwendet und nicht gespeichert, und das Ergebnis wird nicht gecacht.

```graphql
query {
	listToys(limit: 24, latitude: 52.52, longitude: 13.4) {
		items {
			title
			distance
		}
	}
}
```

## Spielzeug einstellen

Erfordert den `Authorization`-Header mit dem dav-Access-Token. Der Preis wird in Cent angegeben (50 bis 100.000, also 0,50 € bis 1.000 €). Beim Erstellen wird zusätzlich ein dav-TableObject mit derselben UUID angelegt. Zum Verkaufen braucht der Nutzer eine vollständige Adresse im Profil (Name, Straße, PLZ, Ort und Land). Hat er noch keine, muss `address` mitgeschickt werden und wird im Profil gespeichert, sonst kommt `ADDRESS_REQUIRED`.

```graphql
mutation {
	createToy(title: "Lego Feuerwehr", description: "Vollständig", price: 1500) {
		uuid
		title
	}
}
```

## Spielzeug bearbeiten und löschen

Nur der Besitzer darf sein Spielzeug ändern oder löschen, und nur solange es nicht verkauft ist (sonst `TOY_ALREADY_SOLD`). Beim Löschen werden auch die Fotos und das dav-TableObject entfernt.

```graphql
mutation {
	updateToy(uuid: "<uuid>", title: "Lego Feuerwehr", description: "Neu", price: 1800) {
		uuid
	}
	deleteToy(uuid: "<uuid>")
}
```

## Fotos hochladen

Fotos werden in DigitalOcean Spaces unter `tripletoy/photos/` gespeichert (`SPACES_ACCESS_KEY`, `SPACES_SECRET_KEY`, `SPACES_BUCKET_NAME`, optional `SPACES_REGION`, Standard `fra1`) und über das CDN ausgeliefert. Ohne diese Variablen werden sie lokal im Verzeichnis `uploads/` gespeichert (`UPLOADS_DIR`, nicht im Git) und unter `/photos/` ausgeliefert, das ist nur für die Entwicklung gedacht. Nur der Besitzer des Spielzeugs darf Fotos hinzufügen (max. 10 Stück, je max. 10 MB, JPEG/PNG/WebP). Der Body ist das rohe Bild, der `Content-Type` der Bildtyp:

```bash
curl -X POST http://localhost:3005/toys/<uuid>/photos \
  -H "Authorization: <access token>" \
  -H "Content-Type: image/jpeg" \
  --data-binary @foto.jpg
```

Ein Foto entfernst du mit `DELETE /toys/<uuid>/photos/<foto-uuid>` (ebenfalls mit `Authorization`-Header). Die Antwort des Uploads enthält `uuid` und `url` (z.B. `/photos/<datei>.jpg`). Über GraphQL sind die Fotos als `photos { uuid url }` am `Toy` abrufbar.

Die Reihenfolge der Fotos änderst du mit `PUT /toys/<uuid>/photos/order` und dem Body `{ "photos": ["<foto-uuid>", …] }` (JSON, mit `Authorization`-Header). Die Liste muss jedes Foto des Spielzeugs genau einmal enthalten, sonst kommt `PHOTO_ORDER_INVALID`. Das erste Foto ist das Titelbild in den Listen und im Checkout, neue Fotos kommen ans Ende. Nach dem Update `npx prisma db push` ausführen (Spalte `position` in `ToyPhoto`).

## Zeichnungen

Angemeldete Nutzer können Kinderzeichnungen hochladen, aus denen ein echtes Spielzeug entsteht (max. 20 Stück, je max. 10 MB, JPEG/PNG/WebP). Der Upload funktioniert wie bei den Fotos, nur an `POST /drawings` (mit `Authorization`-Header und dem rohen Bild als Body). Die Antwort enthält `uuid`, `url`, `status`, `createdAt` und `updatedAt`.

Eine Zeichnung kostet 49,99 € (`drawingPrice`). Sie startet mit dem Status `PENDING_PAYMENT`, und beim Upload wird dafür ein TableObject in dav angelegt (Tabelle `DAV_DRAWING_TABLE_ID`, ohne Angabe die Toy-Tabelle). Bezahlt wird mit dem dav-Checkout: `createDrawingCheckoutSession(uuid, productName, successUrl, cancelUrl)` liefert die Stripe-URL. Nach der Zahlung setzt der `davWebhook` den Status auf `RECEIVED` und speichert die Bestellung samt Lieferadresse in `DrawingOrder`.

`listMyDrawings(limit, offset)` (mit Login) liefert die eigenen Zeichnungen, die neuesten zuerst, mit dem Status `PENDING_PAYMENT`, `RECEIVED`, `IN_PROGRESS`, `COMPLETED` oder `REJECTED`. Den Status ändert vorerst nur ein Admin direkt in der Datenbank (Tabelle `Drawing`).

## Spielzeug kaufen

Bezahlt wird mit dem dav-Checkout (Stripe), wie in PocketLib. Voraussetzungen in `.env`:

- `DAV_TOY_TABLE_ID`: Id der Tabelle „Toy“ der App im dav-Dashboard (muss dort angelegt werden)
- `ADMIN_USER_IDS` (optional): komma-separierte Ids der dav-Nutzer, die Admins sind, z. B. `12,34`. Ohne diese Variable gibt es keinen Admin.

Jedes Spielzeug hat eine Kategorie (`Toy.category`), die bestimmt, wo es angezeigt wird:

- `NORMAL` (Standard): normale Spielzeuge in `listToys` und `listToyLocations`
- `PRODUCT`: unsere Produkte in `listFixedToys` (alle, auch verkaufte)
- `JEWELRY`: handgemachter Kinderschmuck in `listJewelry` (alle, auch verkaufte)
- `DRAWING`: Produkte aus Zeichnungen in `listDrawingToys` (alle, auch verkaufte)

Nur Admins können bei `createToy` eine andere Kategorie als `NORMAL` angeben und mit `updateToyCategory(uuid, category)` die Kategorie eines beliebigen Spielzeugs ändern.
- `DAV_WEBHOOK_KEY`: derselbe Wert wie `WEBHOOK_KEY` in dav-api
- `PUBLIC_URL`: öffentliche URL dieser API (Produktbild im Checkout)

Im dav-Dashboard muss die Webhook-URL der App auf `<API-URL>/davWebhook` zeigen.

```graphql
mutation {
	createToyCheckoutSession(
		uuid: "<toy uuid>"
		successUrl: "http://localhost:3006/toy/<uuid>?purchase=success"
		cancelUrl: "http://localhost:3006/toy/<uuid>"
	) {
		url
	}
}
```

Ablauf: Die Mutation liefert die Stripe-URL, auf die der Käufer weitergeleitet wird (Lieferadresse wird im Checkout abgefragt). Nach der Zahlung ruft dav `POST /davWebhook` mit `order.completed` auf. Das Backend lädt die Bestellung bei dav, speichert sie mit der Lieferadresse als `ToyOrder` und markiert das Spielzeug als verkauft (`sold`). Der Verkäufer sieht die Bestellung über `Toy.order`. Die Auszahlung an den Verkäufer erfolgt nicht über die App.

Bezahlen zwei Käufer gleichzeitig dasselbe Spielzeug, gewinnt die zuerst gemeldete Bestellung. Für die zweite steht ein Hinweis im Log, sie muss manuell erstattet werden.

## E-Mail-Benachrichtigungen

Bei jeder bezahlten Bestellung (Spielzeug oder Zeichnung, `davWebhook`) und bei jeder hochgeladenen Zeichnung (mit dem Bild im Anhang) geht eine E-Mail über [Resend](https://resend.com) an alle Admins (`ADMIN_USER_IDS`). Die Adressen kommen aus ihren dav-Accounts (`retrieveUserById`, eine Stunde zwischengespeichert). Dafür muss `RESEND_API_KEY` in `.env` gesetzt sein, optional `EMAIL_FROM`. Fehler beim Versand werden nur geloggt und lassen Upload bzw. Webhook nicht fehlschlagen.

## Events

Events sind Veranstaltungen in der realen Welt für Kinder und liegen in der Tabelle `Event` (nach dem Update `npx prisma db push` ausführen).

- `listEvents(latitude, longitude, radius)` (ohne Login) liefert die kommenden Events im Umkreis (Standard 50 km, höchstens 500 km), die nächsten zuerst, mit `distance` in km. Events ohne Endzeit gelten ab dem Beginn noch 3 Stunden als bevorstehend. Das Ergebnis hängt vom Standort ab und wird nicht gecacht.
- Admins sind die Nutzer aus `ADMIN_USER_IDS`. Sie verwalten die Events mit `listAllEvents` (auch vergangene) sowie `createEvent`, `updateEvent` und `deleteEvent`. `Profile.isAdmin` zeigt dem Frontend, ob der Nutzer Admin ist.
- Die Position eines Events wird beim Speichern über den Geocoder aus Postleitzahl, Stadt und Land bestimmt (ungefähr, wie bei den Spielzeugen). Wird der Ort nicht gefunden, schlägt das Speichern mit `EVENT_LOCATION_NOT_FOUND` fehl.

## Videos

Videos für Kinder auf dem Spielplatz liegen in der Tabelle `Video` (nach dem Update `npx prisma db push` ausführen).

- `listVideos(category)` (ohne Login, gecacht) liefert die veröffentlichten Videos mit Datei, die neuesten zuerst. `retrieveVideo(uuid)` liefert ein veröffentlichtes Video, Admins bekommen auch Entwürfe.
- Admins (`ADMIN_USER_IDS`) verwalten die Videos mit `listAllVideos` sowie `createVideo`, `updateVideo` und `deleteVideo`. Kategorien: `CRAFTS`, `ANIMALS`, `STORIES`, `LEARNING`, `FUNNY`. Der Status ist `DRAFT` oder `PUBLISHED`, veröffentlicht werden kann ein Video erst, wenn die Datei hochgeladen ist (sonst `VIDEO_FILE_REQUIRED`). Die Länge (`duration` in Sekunden) bestimmt der Browser des Admins.
- Die Dateien werden über REST hochgeladen, nachdem das Video mit `createVideo` angelegt wurde (mit `Authorization`-Header eines Admins, der Body ist die rohe Datei, eine vorhandene Datei wird ersetzt):

```bash
# Video (MP4, MOV oder WebM, max. 1 GB), wird direkt in den Speicher gestreamt
curl -X PUT http://localhost:3005/videos/<uuid>/file \
	-H "Authorization: <dav access token>" \
	-H "Content-Type: video/mp4" \
	--data-binary @video.mp4

# Vorschaubild (JPEG, PNG oder WebP, max. 5 MB)
curl -X PUT http://localhost:3005/videos/<uuid>/thumbnail \
	-H "Authorization: <dav access token>" \
	-H "Content-Type: image/jpeg" \
	--data-binary @vorschau.jpg
```

Die Antworten enthalten `uuid` und `url` bzw. `thumbnailUrl`. Videos liegen in DigitalOcean Spaces unter `tripletoy/videos/`, die Vorschaubilder bei den Fotos. Ohne Spaces werden die Videos lokal unter `uploads/videos/` gespeichert und unter `/video-files/` ausgeliefert. Damit große Videos auch über langsame Verbindungen ankommen, darf eine Anfrage bis zu einer Stunde dauern.

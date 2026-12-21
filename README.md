# Card Binder

A browser app for Pokémon card collectors. Add a card with the computer camera, or by the name printed on the card. The number is optional. The collection is stored in this browser.

## Run locally

From the repository root:

```bash
python3 -m http.server 8765
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765).

Camera capture needs a secure context, so use localhost or HTTPS. Allow camera access when the browser asks.

## Add a card

- **Add with camera:** start the camera and take a picture. The app reads the name and number, searches for the card, and shows the results. Confirm this is the right card, or retake the picture.
- **Add by name and number:** start typing a card name to see matching proposals with each card's picture, name, and number. Choose a proposal to fill the form, enter the printed name and number yourself, for example `Pikachu` and `025/165`, or search by name alone. A name-only search lists every matching card with its number, picture, and set so you can choose. After a search, choose every listed version, such as regular, reverse holo, holo, jumbo, stamped, or metal. Metal appears when a public source lists it, even if TCGdex and CardDex do not.
- **Collection:** press a card to see more info, including set, number, version, rarity, and other printed details.

Card data comes from public sources: [TCGdex](https://tcgdex.dev/) first, then [CardDex](https://carddex.dev/) if needed. Metal versions are added when [Bulbapedia's metal card list](https://bulbapedia.bulbagarden.net/wiki/Metal_cards_(TCG)) includes that printing, even if TCGdex and CardDex do not list metal.

## Camera identification limits

Identification reads the printed name and number from the photo with OCR. It is often unreliable when the card is angled, blurry, sleeved, or covered in glare. Pocket scans, cropped photos, and unusual promo numbers can also fail. When that happens, the app shows the photo and asks you to correct the name and number, search again, or retake the picture.

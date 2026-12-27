# LootSense

**Arena Breakout: Infinite Field Merchant helper**

[Инструкция на русском](README.md) · **English**

Shows what may be inside the Field Merchant's mystery crates in Arena Breakout: Infinite, and whether a crate is worth its price. It listens to the crate sound and looks at the game window. It does not touch the game and sends nothing to the internet.

> **English game client: experimental.** The program knows the Russian crate names and learns names in other languages from crate prices as you hover over crates. This was checked on recordings with the Russian names switched off, not yet on a real English client.

## How to use
1. Install [Node.js](https://nodejs.org) 22 or newer and run `node server.mjs`, or open `Запустить.bat` on Windows. Keep the console window open.
2. Open `http://localhost:5300` in Chrome or Edge on a computer. Choose your map and raid mode and press **“Listen to the game”**. Pick the game window and make sure system audio sharing is on.
3. Open the Field Merchant. Hover over a crate, wait for the price tooltip, then drag the crate. Go on to the next one: there is nothing else to press.

Numbers 1 and 2 mark the best crates to buy: you can buy only two per raid. Turn on the bell to hear a quiet sound when one is found. Purchases are logged in your browser. With a single monitor, open the small window over the game (borderless window mode).

## Colours
- Green: worth it on average, the contents cost more than the crate.
- Dark grey with a picture: checked, not worth it on average.
- Bluish: sound recognised, crate price not read yet.
- Red border: at least a 1% chance of a red item.
- No picture: not checked yet.

The number on a crate is the average profit over many purchases, not a promise.

## Known limits
- 10 of 19 crate names are learned from prices instead of being known from the start.
- 1366×768 screens are not reliable.
- The drop table is from 26 November 2026 and does not update itself.

## Credits and disclaimer
The code is written from scratch. Sounds, pictures and item names belong to the game; the drop table comes from abibuilder.com. This project is not affiliated with Morefun Studios or Tencent. Use it at your own risk: there is no guarantee that the game's developers approve of such helpers.

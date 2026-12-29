# Orion for LG TVs

An app for LG TVs with webOS. It is not in LG's store, so you put it on the TV yourself with LG's free developer tools.

1. On the TV, install **Developer Mode** from the LG Content Store, sign in with an LG developer account and switch it on.
2. On a computer, install [Node.js](https://nodejs.org) and LG's tools: `npm install -g @webos-tools/cli`
3. Connect the computer to the TV once: `ares-setup-device`, then `ares-novacom --device <your tv> --getkey`
4. Download [`orion-lg.ipk`](orion-lg.ipk) from this folder and install it:

```bash
ares-install --device <your tv> orion-lg.ipk
```

5. Open Orion on the TV and enter your server's address, for example `http://192.168.1.10:3001`.

LG switches Developer Mode off after a while. Extend the time in the Developer Mode app now and then, or the TV removes Orion.

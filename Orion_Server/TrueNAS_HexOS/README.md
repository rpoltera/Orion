# Orion on TrueNAS and HexOS

HexOS runs on TrueNAS, so open its TrueNAS screen and follow the same steps.

1. Make a dataset for Orion's own files.
2. Go to **Apps → Discover Apps → ⋮ → Install via YAML**.
3. Paste [`docker-compose.yml`](docker-compose.yml) and change the two folders under `volumes` to your own datasets.
4. Open `http://<your server>:3001` and make your account. After that, everybody else watches at `http://<your server>:3010`: the player has a port of its own, and port 3001 is for admins only. You can change it under Users.

The file uses TrueNAS's own `apps` user (568), so give that user permission to read your media and to write to Orion's dataset.

Not yet tried on real hardware. Please [report](https://github.com/rpoltera/Orion/issues) anything that does not work.

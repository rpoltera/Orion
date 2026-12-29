# Orion on Docker

One image for PCs and ARM boards.

1. Save [`docker-compose.yml`](docker-compose.yml) in a folder of its own.
2. Change the media folder in it to yours.
3. Start it:

```bash
docker compose up -d
```

4. Open `http://<your server>:3001` and make your account. After that, everybody else watches at `http://<your server>:3010`: the player has a port of its own, and port 3001 is for admins only. You can change it under Users. Your media is under `/media` when you add a library.

**Graphics card:** the file has the lines for Intel/AMD and for NVIDIA, ready to switch on.

**Back up:** the `orion-data` folder holds everything Orion keeps.

**Update:** `docker compose pull && docker compose up -d`

To build the image yourself, run this in the top folder of the repository: `docker build -f Orion_Server/Docker/build_files/Dockerfile -t orion .`

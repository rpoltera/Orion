# Orion on Unraid

1. In the Unraid terminal, fetch the template once:

```bash
wget -P /boot/config/plugins/dockerMan/templates-user https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Unraid/orion.xml
```

2. Go to **Docker → Add Container → Template: orion**.
3. Check the media folder and press **Apply**.
4. Open `http://<your server>:3001` and make your account. After that, everybody else watches at `http://<your server>:3010`: the player has a port of its own, and port 3001 is for admins only. You can change it under Users.

Not yet tried on a real Unraid server. Please [report](https://github.com/rpoltera/Orion/issues) anything that does not work.

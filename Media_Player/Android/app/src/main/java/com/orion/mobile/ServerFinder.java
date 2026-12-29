package com.orion.mobile;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.util.LinkedHashSet;
import java.util.Set;

/** Turns what somebody typed ("192.168.1.20", "orion.example.com") into the address of Orion's player. */
final class ServerFinder {
    /** Orion answers HEALTH with this header: "player", or "server 3010" where 3010 is the player's port. */
    private static final String SITE = "X-Orion-Site", HEALTH = "/api/health";
    private static final int PLAYER_PORT = 3010, WAIT = 5000;

    private ServerFinder() {}

    /** The player's address, or null if no Orion answers there. Takes a while: not for the main thread. */
    static String find(String typed) {
        for (String address : candidates(typed)) {
            String player = playerAt(address);
            if (player != null) return player;
        }
        return null;
    }

    static Set<String> candidates(String typed) {
        String text = typed.trim().replaceAll("/+$", "");
        Set<String> found = new LinkedHashSet<>();
        if (text.isEmpty()) return found;
        boolean complete = text.matches("(?i)https?://.*");
        URI address;
        try { address = URI.create(complete ? text : "http://" + text); } catch (IllegalArgumentException wrong) { return found; }
        if (address.getHost() == null) return found;
        if (complete || address.getPort() != -1) found.add(originOf(address.getScheme(), address.getHost(), address.getPort()));
        if (address.getPort() == -1) {
            found.add(originOf("http", address.getHost(), PLAYER_PORT));
            found.add(originOf("https", address.getHost(), -1));
            found.add(originOf("http", address.getHost(), -1));
        }
        return found;
    }

    private static String originOf(String scheme, String host, int port) { return scheme.toLowerCase() + "://" + host + (port == -1 ? "" : ":" + port); }

    private static String playerAt(String address) {
        HttpURLConnection line = null;
        try {
            line = (HttpURLConnection) new URL(address + HEALTH).openConnection();
            line.setConnectTimeout(WAIT);
            line.setReadTimeout(WAIT);
            line.getResponseCode();
            String site = line.getHeaderField(SITE);
            if (site == null) return null;
            URL answered = line.getURL();      // after a redirect to https
            String[] words = site.split(" ");
            // The server's own page is for admins; everybody watches on the player's port.
            if (words[0].equals("server") && words.length > 1) return originOf(answered.getProtocol(), answered.getHost(), Integer.parseInt(words[1]));
            return originOf(answered.getProtocol(), answered.getHost(), answered.getPort());
        } catch (IOException | RuntimeException unreachable) {
            return null;
        } finally {
            if (line != null) line.disconnect();
        }
    }
}

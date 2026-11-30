package com.apptracker.config;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The two stores (Milestone 11). The site has one part per store and never
 * mixes them. Every list-type endpoint takes {@code ?store=}; when it is
 * missing the store is Apple, so older clients behave as before.
 */
public final class Stores {

    public static final String APPLE = "apple";
    public static final String PLAY = "play";

    /** Apple App IDs are digits; Google Play ids are package names (com.example.game). */
    private static final Pattern APPLE_ID = Pattern.compile("\\d+");
    private static final Pattern PACKAGE_NAME = Pattern.compile("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+");

    private Stores() {
    }

    /** {@code ?store=} → "apple" (also when missing) or "play"; anything else is a 400. */
    public static String of(String store) {
        if (store == null || store.isBlank()) return APPLE;
        String s = store.trim().toLowerCase(Locale.ROOT);
        if (s.equals(APPLE) || s.equals(PLAY)) return s;
        throw new IllegalArgumentException("Unknown store '" + store + "' (use apple or play)");
    }

    /** The store an app id belongs to, or null when it is neither form. The two forms cannot collide. */
    public static String ofAppId(String id) {
        if (id == null) return null;
        String s = id.trim();
        if (APPLE_ID.matcher(s).matches()) return APPLE;
        if (PACKAGE_NAME.matcher(s).matches()) return PLAY;
        return null;
    }

    /** {@code setting} key of a store's event rules: Apple keeps the original key. */
    public static String rulesKey(String store) {
        return APPLE.equals(of(store)) ? "event_rules" : "event_rules_" + of(store);
    }
}

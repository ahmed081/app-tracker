package com.apptracker.play;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The Google Play extras (Milestone 11.1 §1): their definitions, defaults,
 * limits and validation. Pure. The settings live in {@code setting} key
 * {@code play_extras} as {@code {budgetPerHour, extras: {id: {enabled, ...params}}}};
 * a missing row means every extra is off. The collector reads the same JSON
 * (collector/src/play/extras/settings.js mirrors the defaults).
 */
public final class PlayExtras {

    public static final String SETTING_KEY = "play_extras";
    public static final int DEFAULT_BUDGET = 200;
    public static final int MAX_BUDGET = 2000;
    public static final List<String> SCOPES = List.of("top25", "top100", "followed", "newcomers");

    /** HOURS / DAYS / INT: a whole number within [min, max]; SCOPES: a non-empty subset of SCOPES; TERMS: words; BOOL. */
    public enum ParamType { HOURS, DAYS, INT, SCOPES, TERMS, BOOL }

    public record ParamSpec(String name, ParamType type, Object defaultValue, Integer min, Integer max) {
    }

    /**
     * @param number the extra's number in the spec (1–7)
     * @param job    the collector job that serves it ("details" serves 1, 2 and 7)
     */
    public record Definition(String id, int number, String job, List<ParamSpec> params) {
    }

    private static ParamSpec hours(String name, int def, int min, int max) {
        return new ParamSpec(name, ParamType.HOURS, def, min, max);
    }

    private static ParamSpec scopes(String... def) {
        return new ParamSpec("scopes", ParamType.SCOPES, List.of(def), null, null);
    }

    public static final List<Definition> DEFINITIONS = List.of(
            new Definition("preregistration", 1, "details", List.of(
                    hours("periodHours", 24, 6, 168),
                    new ParamSpec("afterLaunchDays", ParamType.DAYS, 30, 1, 90),
                    hours("afterLaunchPeriodHours", 168, 24, 720))),
            new Definition("installs", 2, "details", List.of(hours("periodHours", 24, 6, 720), scopes("top25"))),
            new Definition("similar", 3, "similar", List.of(hours("periodHours", 168, 24, 720), scopes("top25"))),
            new Definition("developer", 4, "developer", List.of(hours("periodHours", 168, 24, 720), scopes("top25"))),
            new Definition("reviews", 5, "reviews", List.of(hours("periodHours", 24, 6, 720), scopes("top25"),
                    new ParamSpec("maxPages", ParamType.INT, 2, 1, 10))),
            new Definition("suggest", 6, "suggest", List.of(hours("periodHours", 24, 6, 720),
                    new ParamSpec("terms", ParamType.TERMS, List.of("tongits", "pusoy", "sabong", "color game"), 0, 50),
                    new ParamSpec("useRadarThemes", ParamType.BOOL, true, null, null))),
            new Definition("business", 7, "details", List.of(hours("periodHours", 168, 24, 720), scopes("top100"))));

    public static final int TERM_MIN = 2;
    public static final int TERM_MAX = 40;

    private PlayExtras() {
    }

    /** Every extra off, every parameter at its default. */
    public static Map<String, Object> defaults() {
        Map<String, Object> extras = new LinkedHashMap<>();
        for (Definition d : DEFINITIONS) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("enabled", false);
            d.params().forEach(p -> e.put(p.name(), p.defaultValue()));
            extras.put(d.id(), e);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("budgetPerHour", DEFAULT_BUDGET);
        out.put("extras", extras);
        return out;
    }

    /**
     * Problems per field ("budgetPerHour", "extras.reviews.maxPages"), empty when valid.
     * Missing extras and parameters are fine: they keep their defaults.
     */
    public static Map<String, String> validate(Map<String, Object> in) {
        Map<String, String> errors = new LinkedHashMap<>();
        if (in == null) {
            errors.put("body", "Required");
            return errors;
        }
        Object budget = in.get("budgetPerHour");
        if (budget != null && !(isWhole(budget) && ((Number) budget).intValue() >= 0 && ((Number) budget).intValue() <= MAX_BUDGET)) {
            errors.put("budgetPerHour", "Must be a whole number between 0 and " + MAX_BUDGET);
        }
        Object extras = in.get("extras");
        if (extras == null) return errors;
        if (!(extras instanceof Map<?, ?> map)) {
            errors.put("extras", "Must be an object");
            return errors;
        }
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            String id = String.valueOf(entry.getKey());
            Definition def = DEFINITIONS.stream().filter(d -> d.id().equals(id)).findFirst().orElse(null);
            if (def == null) {
                errors.put("extras." + id, "Unknown extra");
                continue;
            }
            if (!(entry.getValue() instanceof Map<?, ?> values)) {
                errors.put("extras." + id, "Must be an object");
                continue;
            }
            Object enabled = values.get("enabled");
            if (enabled != null && !(enabled instanceof Boolean)) errors.put("extras." + id + ".enabled", "Must be true or false");
            for (ParamSpec p : def.params()) {
                Object v = values.get(p.name());
                if (v == null) continue;
                String problem = check(p, v);
                if (problem != null) errors.put("extras." + id + "." + p.name(), problem);
            }
        }
        return errors;
    }

    private static String check(ParamSpec p, Object v) {
        switch (p.type()) {
            case HOURS, DAYS, INT -> {
                if (!isWhole(v) || ((Number) v).intValue() < p.min() || ((Number) v).intValue() > p.max()) {
                    return "Must be a whole number between " + p.min() + " and " + p.max();
                }
            }
            case BOOL -> {
                if (!(v instanceof Boolean)) return "Must be true or false";
            }
            case SCOPES -> {
                if (!(v instanceof List<?> list) || list.isEmpty() || !list.stream().allMatch(SCOPES::contains)) {
                    return "Pick at least one of " + SCOPES;
                }
            }
            case TERMS -> {
                if (!(v instanceof List<?> list) || list.size() > p.max()) return "At most " + p.max() + " terms";
                for (Object t : list) {
                    if (!(t instanceof String s) || s.trim().length() < TERM_MIN || s.trim().length() > TERM_MAX) {
                        return "Each term needs " + TERM_MIN + " to " + TERM_MAX + " characters";
                    }
                }
            }
        }
        return null;
    }

    private static boolean isWhole(Object v) {
        return v instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue());
    }

    /**
     * The full settings: the defaults, overridden by the valid values in {@code saved}.
     * Unknown extras and parameters are dropped; terms are trimmed, lower case, no duplicates.
     */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> normalize(Map<String, Object> saved) {
        Map<String, Object> out = defaults();
        if (saved == null) return out;
        Object budget = saved.get("budgetPerHour");
        if (budget != null && validate(Map.of("budgetPerHour", budget)).isEmpty()) {
            out.put("budgetPerHour", ((Number) budget).intValue());
        }
        Map<String, Object> extras = (Map<String, Object>) out.get("extras");
        if (!(saved.get("extras") instanceof Map<?, ?> given)) return out;
        for (Definition d : DEFINITIONS) {
            if (!(given.get(d.id()) instanceof Map<?, ?> values)) continue;
            Map<String, Object> e = (Map<String, Object>) extras.get(d.id());
            if (values.get("enabled") instanceof Boolean b) e.put("enabled", b);
            for (ParamSpec p : d.params()) {
                Object v = values.get(p.name());
                if (v == null || check(p, v) != null) continue;
                e.put(p.name(), switch (p.type()) {
                    case HOURS, DAYS, INT -> ((Number) v).intValue();
                    case SCOPES -> ((List<?>) v).stream().map(String::valueOf).distinct().toList();
                    case TERMS -> ((List<?>) v).stream().map(t -> ((String) t).trim().toLowerCase()).distinct().toList();
                    case BOOL -> v;
                });
            }
        }
        return out;
    }

    /** The extras switched on, in definition order. */
    @SuppressWarnings("unchecked")
    public static List<String> enabled(Map<String, Object> settings) {
        Map<String, Object> extras = (Map<String, Object>) settings.get("extras");
        List<String> out = new ArrayList<>();
        for (Definition d : DEFINITIONS) {
            Object e = extras.get(d.id());
            if (e instanceof Map<?, ?> m && Boolean.TRUE.equals(m.get("enabled"))) out.add(d.id());
        }
        return out;
    }
}

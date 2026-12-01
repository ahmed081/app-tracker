package com.apptracker.watch;

import com.apptracker.api.ApiModel.AppCard;
import com.apptracker.api.ApiModel.EventRow;
import com.apptracker.api.EventText;
import com.apptracker.api.NotFoundException;
import com.apptracker.api.QueryRepository;
import com.apptracker.api.TimeWindow;
import com.apptracker.manage.RulesStore;
import com.apptracker.manage.ValidationException;
import com.apptracker.watch.AlertMatcher.Alert;
import com.apptracker.watch.AlertMatcher.AlertEvent;
import com.apptracker.watch.AlertMatcher.Target;
import com.apptracker.watch.AlertModel.AlertCount;
import com.apptracker.watch.AlertModel.AlertPreview;
import com.apptracker.watch.AlertModel.AlertRow;
import com.apptracker.watch.AlertModel.AlertsResponse;
import com.apptracker.watch.WatchRepository.WatchRow;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Alerts (Milestone 9): the events that match an active watch's rule, computed
 * at read time for one store, after de-duplication and the 3-hour cooldown.
 * Nothing is stored but each store's "last seen" time.
 */
@Service
public class AlertService {

    public static final int DEFAULT_LIMIT = 50;
    public static final int MAX_LIMIT = 200;
    public static final Duration NEVER_SEEN = Duration.ofDays(7);
    public static final Duration MAX_UNREAD = Duration.ofDays(30);
    public static final Duration MAX_WINDOW = Duration.ofDays(90);

    private final AlertRepository repo;
    private final WatchRepository watches;
    private final QueryRepository query;
    private final RulesStore rules;
    private final Clock clock;

    public AlertService(AlertRepository repo, WatchRepository watches, QueryRepository query, RulesStore rules, Clock clock) {
        this.repo = repo;
        this.watches = watches;
        this.query = query;
        this.rules = rules;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ read

    /**
     * @param app       only alerts about this app (store id)
     * @param chart     only alerts in this chart
     * @param developer only alerts of watches on this developer (its store id or name)
     * @param type      only this alert type
     * @param before    the {@code next} cursor of the previous page
     */
    public AlertsResponse alerts(String store, String window, String app, String chart, String developer, String type,
                                 String before, Integer limit) {
        Instant now = clock.instant();
        Duration span = span(window, "7d");
        Instant seenAt = repo.seenAt(store).orElse(null);
        List<Alert> all = visible(store, now.minus(span), now, targets(store));
        Long dev = developer == null || developer.isBlank() ? null : watches.developerId(store, developer.trim()).orElse(-1L);
        List<Alert> filtered = all.stream()
                .filter(a -> chart == null || chart.isBlank() || chart.equals(a.event().chartKey()))
                .filter(a -> type == null || type.isBlank() || type.equals(a.type()))
                .filter(a -> dev == null || dev.equals(a.watch().developerId()))
                .sorted(NEWEST_FIRST).toList();
        List<AlertRow> rows = rows(filtered, seenAt, now);
        if (app != null && !app.isBlank()) {
            rows = rows.stream().filter(r -> r.event().app() != null && app.equals(r.event().app().storeAppId())).toList();
        }
        if (before != null && !before.isBlank()) {
            Cursor c = Cursor.parse(before);
            rows = rows.stream().filter(r -> c.isAfter(r)).toList();
        }
        int n = limit == null || limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        String next = rows.size() > n ? Cursor.of(rows.get(n - 1)) : null;
        return new AlertsResponse(store, TimeWindow.parse(window, "7d").label(), seenAt,
                rows.size() > n ? rows.subList(0, n) : rows, next);
    }

    /** Unread: newer than "last seen" (at most 30 days back), or the last 7 days when never seen. */
    public AlertCount count(String store) {
        Instant now = clock.instant();
        Instant seenAt = repo.seenAt(store).orElse(null);
        Instant from = seenAt == null ? now.minus(NEVER_SEEN) : later(seenAt, now.minus(MAX_UNREAD));
        return new AlertCount(store, visible(store, from, now, targets(store)).size(), seenAt);
    }

    public AlertCount markSeen(String store) {
        repo.markSeen(store, clock.instant());
        return count(store);
    }

    /** The rule editor's preview: one app watch with a draft rule, over the last 7 days. */
    public AlertPreview preview(long watchId, AlertRule draft) {
        WatchRow row = watches.watch(watchId).orElseThrow(() -> new NotFoundException("No watch " + watchId));
        if (!WatchModel.APP.equals(row.watch().kind())) {
            throw new ValidationException("watchId", "Only an app watch has an editable rule");
        }
        String store = row.watch().store();
        Map<String, String> errors = draft.validate(rules.current(store).tiers(), store);
        if (!errors.isEmpty()) throw new ValidationException(errors);
        Target t = new Target(row.watch().id(), WatchModel.APP, store, row.appId(), row.watch().chartKey(), null,
                draft.normalized());
        Instant now = clock.instant();
        List<Alert> alerts = visible(store, now.minus(NEVER_SEEN), now, List.of(t)).stream().sorted(NEWEST_FIRST).toList();
        Instant seenAt = repo.seenAt(store).orElse(null);
        return new AlertPreview(watchId, "7d", alerts.size(), rows(alerts.stream().limit(3).toList(), seenAt, now));
    }

    // ------------------------------------------------------------------ assembly

    static final Comparator<Alert> NEWEST_FIRST = AlertMatcher.OLDEST_FIRST.reversed();

    /** Active watches of the store, as the matcher needs them. */
    List<Target> targets(String store) {
        return watches.watches(true, store).stream().map(r -> new Target(r.watch().id(), r.watch().kind(),
                r.watch().store(), r.appId(), r.watch().chartKey(), r.developerId(), r.watch().rule())).toList();
    }

    /** Alerts in (from, to] after de-duplication and cooldown (the cooldown also sees the 3 hours before). */
    List<Alert> visible(String store, Instant from, Instant to, List<Target> targets) {
        if (targets.isEmpty()) return List.of();
        Set<Long> apps = targets.stream().filter(t -> WatchModel.APP.equals(t.kind())).map(Target::appId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Set<String> chartKeys = targets.stream().filter(t -> WatchModel.CHART.equals(t.kind())).map(Target::chartKey)
                .collect(Collectors.toSet());
        Set<Long> charts = chartKeys.stream().map(k -> query.chartByKey(k).map(c -> c.id()).orElse(null))
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> devs = targets.stream().filter(t -> WatchModel.DEVELOPER.equals(t.kind())).map(Target::developerId)
                .filter(Objects::nonNull).collect(Collectors.toSet());

        Instant since = from.minus(AlertMatcher.COOLDOWN);
        List<AlertEvent> events = new ArrayList<>(repo.chartEvents(store, since, to, apps, charts, devs));
        events.addAll(repo.versionChanges(store, since, to, apps));
        if ("play".equals(store)) events.addAll(repo.playEvents(since, to, apps, devs));
        events.addAll(repo.developerNewApps(store, since, to, devs));

        List<Alert> matched = AlertMatcher.alerts(events, targets, Map.of(store, rules.current(store).tiers()));
        return AlertMatcher.cooldown(matched).stream().filter(a -> a.event().at().isAfter(from)).toList();
    }

    /** API rows, names looked up per country, in the given order. */
    List<AlertRow> rows(List<Alert> alerts, Instant seenAt, Instant now) {
        Map<String, List<Long>> byCountry = new HashMap<>();
        for (Alert a : alerts) byCountry.computeIfAbsent(a.event().country(), k -> new ArrayList<>()).add(a.event().appId());
        Map<String, Map<Long, AppCard>> cards = new HashMap<>();
        byCountry.forEach((country, ids) -> cards.put(country, query.cards(country, ids)));
        Map<Long, String> developerNames = new LinkedHashMap<>();
        Instant newSince = seenAt == null ? now.minus(NEVER_SEEN) : seenAt;
        List<AlertRow> out = new ArrayList<>(alerts.size());
        for (Alert a : alerts) {
            AlertEvent e = a.event();
            AppCard card = cards.getOrDefault(e.country(), Map.of()).get(e.appId());
            String name = card == null ? null : card.name();
            String text = switch (a.type()) {
                case AlertMatcher.NEW_VERSION -> (name == null ? "An app" : name) + " released version " + e.to();
                case AlertMatcher.DEV_NEW_APP -> "New app from the developer: " + (name == null ? "an app" : name);
                case AlertMatcher.DEV_TOP_ENTRY -> EventText.describe("ENTERED_TOP_N", e.tier(), e.previousRank(),
                        e.currentRank(), name);
                case "LAUNCHED" -> (name == null ? "An app" : name) + " launched";
                case "PREREGISTER_OPENED" -> (name == null ? "An app" : name) + " opened pre-registration";
                case "INSTALLS_MILESTONE" -> (name == null ? "An app" : name) + " reached " + e.to() + " installs";
                default -> EventText.describe(a.type(), e.tier(), e.previousRank(), e.currentRank(), name);
            };
            String developer = null;
            if (WatchModel.DEVELOPER.equals(a.watch().kind()) && a.watch().developerId() != null) {
                developer = developerNames.computeIfAbsent(a.watch().developerId(),
                        id -> card != null ? card.developer() : null);
            }
            EventRow row = new EventRow(e.id(), e.at(), AlertMatcher.APP_LEVEL.contains(a.type()) && !AlertMatcher.DEV_NEW_APP.equals(a.type())
                    ? null : e.chartKey(), card, a.type(), e.tier(), e.previousRank(), e.currentRank(), e.importance(), true,
                    null, false, text);
            out.add(new AlertRow(e.key(), row, a.watch().watchId(), a.watch().kind(), developer, e.at().isAfter(newSince),
                    e.from(), e.to()));
        }
        return out;
    }

    private static Duration span(String window, String fallback) {
        Duration d = Duration.ofMinutes(TimeWindow.parse(window, fallback).minutes());
        return d.compareTo(MAX_WINDOW) > 0 ? MAX_WINDOW : d;
    }

    private static Instant later(Instant a, Instant b) {
        return a.isAfter(b) ? a : b;
    }

    /** "Load more": the last row's time and key; the next page has older rows. */
    record Cursor(Instant at, String key) {
        static String of(AlertRow r) {
            return r.event().at().toEpochMilli() + "~" + r.key();
        }

        static Cursor parse(String s) {
            int i = s.indexOf('~');
            try {
                if (i <= 0) throw new IllegalArgumentException();
                return new Cursor(Instant.ofEpochMilli(Long.parseLong(s.substring(0, i))), s.substring(i + 1));
            } catch (IllegalArgumentException e) {
                throw new ValidationException("before", "Use the next value of the previous page");
            }
        }

        /** True when the row comes after this cursor in newest-first order. */
        boolean isAfter(AlertRow r) {
            int c = r.event().at().compareTo(at);
            return c < 0 || (c == 0 && r.key().compareTo(key) < 0);
        }
    }
}

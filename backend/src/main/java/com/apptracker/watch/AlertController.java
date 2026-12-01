package com.apptracker.watch;

import com.apptracker.config.Stores;
import com.apptracker.watch.AlertModel.AlertCount;
import com.apptracker.watch.AlertModel.AlertPreview;
import com.apptracker.watch.AlertModel.AlertsResponse;
import com.apptracker.watch.AlertModel.SeenRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Arrays;
import java.util.List;

/**
 * Alerts of one store's watches, computed at read time. Reads are open;
 * "mark as seen" needs X-Admin-Key when ADMIN_KEY is set (see WebConfig).
 */
@RestController
@RequestMapping("/api/alerts")
public class AlertController {

    private final AlertService service;

    public AlertController(AlertService service) {
        this.service = service;
    }

    /** Matching alerts after cooldown, newest first; "Load more" passes the previous page's {@code next} as before. */
    @GetMapping
    public AlertsResponse alerts(@RequestParam(required = false) String store,
                                 @RequestParam(defaultValue = "7d") String window,
                                 @RequestParam(required = false) String app,
                                 @RequestParam(required = false) String chart,
                                 @RequestParam(required = false) String developer,
                                 @RequestParam(required = false) String type,
                                 @RequestParam(required = false) String before,
                                 @RequestParam(required = false) Integer limit) {
        return service.alerts(Stores.of(store), window, app, chart, developer, type, before, limit);
    }

    /** {unread, seenAt} of one store, for the bell. */
    @GetMapping("/count")
    public AlertCount count(@RequestParam(required = false) String store) {
        return service.count(Stores.of(store));
    }

    /** Sets the store's "last seen" to now. */
    @PostMapping("/seen")
    public AlertCount seen(@RequestBody(required = false) SeenRequest body) {
        return service.markSeen(Stores.of(body == null ? null : body.store()));
    }

    /**
     * With this draft rule, the watch's alerts over the last 7 days (count and 3 newest).
     * eventTypes and tiers are comma-separated.
     */
    @GetMapping("/preview")
    public AlertPreview preview(@RequestParam long watchId, @RequestParam(defaultValue = "IMPORTANT") String preset,
                                @RequestParam(required = false) String eventTypes,
                                @RequestParam(required = false) Integer minPlaces,
                                @RequestParam(required = false) String tiers) {
        return service.preview(watchId, new AlertRule(preset, list(eventTypes), minPlaces, ints(tiers)));
    }

    private static List<String> list(String csv) {
        if (csv == null || csv.isBlank()) return null;
        return Arrays.stream(csv.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }

    private static List<Integer> ints(String csv) {
        List<String> parts = list(csv);
        if (parts == null) return null;
        try {
            return parts.stream().map(Integer::valueOf).toList();
        } catch (NumberFormatException e) {
            throw new com.apptracker.manage.ValidationException("tiers", "Numbers, comma-separated");
        }
    }
}

package com.apptracker.watch;

import com.apptracker.api.ApiModel.EventRow;

import java.time.Instant;
import java.util.List;

/** JSON shapes of the alerts API (/api/alerts). */
public final class AlertModel {

    private AlertModel() {
    }

    /**
     * One alert: the event in the shape of the app pages' events (event.chart is null for
     * app-level alerts: NEW_VERSION, DEV_NEW_APP and the Google Play app events).
     *
     * @param key       unique per source event; the paging cursor uses it
     * @param watchKind APP, CHART or DEVELOPER: the watch it is shown for
     * @param isNew     newer than this store's "last seen"
     * @param from      the value before (NEW_VERSION: old version; INSTALLS_MILESTONE: old installs text)
     * @param to        the value after
     */
    public record AlertRow(String key, EventRow event, long watchId, String watchKind, String developer, boolean isNew,
                           String from, String to) {
    }

    /** @param next cursor for "Load more" (pass it as {@code before}); null on the last page */
    public record AlertsResponse(String store, String window, Instant seenAt, List<AlertRow> alerts, String next) {
    }

    /** @param seenAt null = never marked as seen (unread counts the last 7 days) */
    public record AlertCount(String store, int unread, Instant seenAt) {
    }

    public record SeenRequest(String store) {
    }

    /** What the rule editor shows: alerts over the last 7 days with a draft rule, and the newest 3. */
    public record AlertPreview(long watchId, String window, int count, List<AlertRow> examples) {
    }
}

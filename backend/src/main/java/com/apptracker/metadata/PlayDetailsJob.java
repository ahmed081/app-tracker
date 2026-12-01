package com.apptracker.metadata;

import com.apptracker.config.AppProperties;
import com.apptracker.metadata.MetadataRepository.PlayRaw;
import com.apptracker.play.PlayExtrasJob;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.util.List;

/**
 * Milestone 11: turns the Google Play app details stored by the collector
 * (raw_play_details) into the same app details and daily ratings as Apple's
 * Lookup. Google Play has no lookup API, so the backend never calls Google.
 * Runs every minute, with the metadata switch (METADATA_ENABLED).
 */
@Service
public class PlayDetailsJob {

    private static final Logger log = LoggerFactory.getLogger(PlayDetailsJob.class);
    private static final int BATCH = 200;

    public record RunSummary(int rows, int ok, int notFound, int errors) {
    }

    private final MetadataRepository repo;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final boolean enabled;
    private final PlayExtrasJob extras;

    public PlayDetailsJob(MetadataRepository repo, TransactionTemplate tx, AppProperties props, Clock clock,
                          PlayExtrasJob extras) {
        this.repo = repo;
        this.extras = extras;
        this.tx = tx;
        this.clock = clock;
        this.enabled = props.metadata().enabled();
    }

    @Scheduled(initialDelayString = "45000", fixedDelayString = "60000")
    public void scheduledRun() {
        if (!enabled) return;
        try {
            RunSummary s = runOnce();
            if (s.rows() > 0) log.info("play details: {}", s);
        } catch (RuntimeException e) {
            log.error("play details run failed", e);
        }
    }

    /** Processes every pending row, in batches, oldest first. */
    public synchronized RunSummary runOnce() {
        int rows = 0, ok = 0, notFound = 0, errors = 0;
        for (;;) {
            List<PlayRaw> batch = repo.pendingPlayDetails(BATCH);
            if (batch.isEmpty()) break;
            for (PlayRaw raw : batch) {
                switch (processOne(raw)) {
                    case "OK" -> ok++;
                    case "NOT_FOUND" -> notFound++;
                    default -> errors++;
                }
                rows++;
            }
            if (batch.size() < BATCH) break;
        }
        return new RunSummary(rows, ok, notFound, errors);
    }

    /** @return the check status written: OK, NOT_FOUND or ERROR */
    String processOne(PlayRaw raw) {
        AppDetails details = null;
        String status;
        if (raw.error() != null) {
            // The library says "App not found (404)" when the app is gone from Play in that country.
            status = raw.error().contains("(404)") ? "NOT_FOUND" : "ERROR";
        } else {
            try {
                details = PlayDetailsParser.parse(raw.body());
                status = "OK";
            } catch (Exception e) {
                log.warn("play details {}: unreadable body ({})", raw.id(), e.getMessage());
                status = "ERROR";
            }
        }
        final AppDetails d = details;
        final String s = status;
        tx.executeWithoutResult(t -> {
            if (d != null) {
                // The day of the ratings is the day the collector read them.
                repo.saveVersion(raw.appId(), raw.countryCode(), d, raw.collectedAt());
                repo.saveRating(raw.appId(), raw.countryCode(), d, raw.collectedAt());
                // M11.1: daily status (pre-registration, business model) and installs.
                extras.saveDetails(raw.appId(), raw.countryCode(), raw.collectedAt(), raw.body());
            }
            repo.recordCheck(raw.appId(), raw.countryCode(), s, raw.collectedAt());
            repo.markPlayDetailsProcessed(raw.id(), clock.instant());
        });
        return status;
    }
}

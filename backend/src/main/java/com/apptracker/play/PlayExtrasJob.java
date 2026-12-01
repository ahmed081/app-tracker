package com.apptracker.play;

import com.apptracker.config.AppProperties;
import com.apptracker.play.PlayParsers.Card;
import com.apptracker.play.PlayParsers.Review;
import com.apptracker.play.PlayRepository.RawExtra;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Milestone 11.1: turns the extras stored by the collector (raw_play_extra) into
 * the derived tables: similar links, developer catalogues, review texts and daily
 * review counts, search suggestions. Status and installs come from M11's details
 * (see {@link #saveDetails}). Every 5 minutes, with the metadata switch.
 * The backend never calls Google.
 */
@Service
public class PlayExtrasJob {

    private static final Logger log = LoggerFactory.getLogger(PlayExtrasJob.class);
    private static final int BATCH = 200;

    public record RunSummary(int rows, int ok, int failed) {
    }

    private final PlayRepository repo;
    private final PlayPageRepository page;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final boolean enabled;

    public PlayExtrasJob(PlayRepository repo, PlayPageRepository page, TransactionTemplate tx, Clock clock,
                         AppProperties props) {
        this.repo = repo;
        this.page = page;
        this.tx = tx;
        this.clock = clock;
        this.enabled = props.metadata().enabled();
    }

    @Scheduled(initialDelayString = "75000", fixedDelayString = "300000")
    public void scheduledRun() {
        if (!enabled) return;
        try {
            RunSummary s = runOnce();
            if (s.rows() > 0) log.info("play extras: {}", s);
        } catch (RuntimeException e) {
            log.error("play extras run failed", e);
        }
    }

    public synchronized RunSummary runOnce() {
        int rows = 0, ok = 0, failed = 0;
        for (;;) {
            List<RawExtra> batch = repo.pendingExtras(BATCH);
            if (batch.isEmpty()) break;
            for (RawExtra raw : batch) {
                boolean done;
                try {
                    done = Boolean.TRUE.equals(tx.execute(t -> {
                        boolean r = process(raw);
                        repo.markExtraProcessed(raw.id(), clock.instant());
                        return r;
                    }));
                } catch (RuntimeException e) {
                    // An unreadable body is marked processed so it is not retried forever.
                    log.warn("play extra {} ({}): {}", raw.id(), raw.kind(), e.getMessage());
                    repo.markExtraProcessed(raw.id(), clock.instant());
                    done = false;
                }
                rows++;
                if (done) ok++; else failed++;
            }
            if (batch.size() < BATCH) break;
        }
        return new RunSummary(rows, ok, failed);
    }

    /** @return true when the row held data */
    boolean process(RawExtra raw) {
        if (raw.error() != null || raw.body() == null) return false;
        try {
            switch (raw.kind()) {
                case "similar" -> {
                    List<Card> cards = PlayParsers.cards(raw.body());
                    Map<String, Long> ids = repo.appIds(cards.stream().map(Card::appId).toList());
                    for (Card c : cards) {
                        Long id = ids.get(c.appId());
                        if (id != null && !id.equals(raw.appId())) repo.saveSimilar(raw.appId(), id, raw.country(), c, raw.collectedAt());
                    }
                }
                case "developer" -> {
                    List<Card> cards = PlayParsers.cards(raw.body());
                    Map<String, Long> ids = repo.appIds(cards.stream().map(Card::appId).toList());
                    for (Card c : cards) {
                        Long id = ids.get(c.appId());
                        if (id != null) repo.saveDeveloperApp(raw.term(), id, raw.country(), c, raw.collectedAt());
                    }
                }
                case "reviews" -> {
                    List<Review> reviews = PlayParsers.reviews(raw.body());
                    repo.saveReviews(raw.appId(), raw.country(), reviews);
                    Set<LocalDate> days = reviews.stream().map(r -> LocalDate.ofInstant(r.date(), ZoneOffset.UTC))
                            .collect(Collectors.toSet());
                    // Recount each touched day from every stored review of that day.
                    for (PlayParsers.ReviewDay d : PlayParsers.reviewDays(repo.reviewsOnDays(raw.appId(), raw.country(), days))) {
                        repo.saveReviewDay(raw.appId(), raw.country(), d);
                    }
                }
                case "suggest" -> repo.saveSuggest(raw.term(), raw.country(),
                        LocalDate.ofInstant(raw.collectedAt(), ZoneOffset.UTC), PlayParsers.suggestions(raw.body()));
                default -> {
                    return false;
                }
            }
            return true;
        } catch (java.io.IOException e) {
            throw new IllegalArgumentException("unreadable body: " + e.getMessage(), e);
        }
    }

    /**
     * Status (pre-registration, business model) and installs of one processed
     * app() result, on the day it was collected. Called by M11's PlayDetailsJob
     * for every Play details row, in its transaction.
     */
    public void saveDetails(long appId, String country, java.time.Instant collectedAt, String body) {
        PlayParsers.Details d;
        try {
            d = PlayParsers.details(body);
        } catch (java.io.IOException e) {
            return;   // PlayDetailsJob already records unreadable bodies
        }
        LocalDate day = LocalDate.ofInstant(collectedAt, ZoneOffset.UTC);
        repo.saveStatusDay(appId, country, day, d.status());
        if (d.installs() != null) repo.saveInstallsDay(appId, country, day, d.installs());
        saveListingChanges(appId, country, collectedAt, body);
    }

    /**
     * M11.2: the store listing changes of this app() result against the app's
     * previous details in that country (title, summary, images, video, description).
     */
    void saveListingChanges(long appId, String country, java.time.Instant collectedAt, String body) {
        java.util.Optional<String> previous = page.previousDetails(appId, country, collectedAt);
        if (previous.isEmpty()) return;
        try {
            for (PlayAppPage.ListingChange c : PlayAppPage.listingChanges(previous.get(), body)) {
                page.saveListingChange(appId, country, collectedAt, c);
            }
        } catch (java.io.IOException e) {
            // An unreadable previous body has no listing to compare with.
        }
    }
}

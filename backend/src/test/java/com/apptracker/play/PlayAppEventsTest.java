package com.apptracker.play;

import com.apptracker.play.PlayAppEvents.Event;
import com.apptracker.play.PlayAppEvents.InstallsPoint;
import com.apptracker.play.PlayAppEvents.StatusPoint;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class PlayAppEventsTest {

    private static final LocalDate D = LocalDate.of(2026, 10, 1);

    private static StatusPoint s(int day, Boolean prereg, Boolean early) {
        return new StatusPoint(D.plusDays(day), prereg, early);
    }

    @Test
    void preregistrationOpensThenTheGameLaunches() {
        List<StatusPoint> status = List.of(s(0, true, false), s(1, true, false), s(5, false, false), s(6, false, false));
        assertEquals(List.of(new Event(PlayAppEvents.PREREGISTER_OPENED, D, null, null),
                new Event(PlayAppEvents.LAUNCHED, D.plusDays(5), null, null)), PlayAppEvents.of(status, List.of()));
        assertEquals(D.plusDays(5), PlayAppEvents.launchedOn(status));
        assertNull(PlayAppEvents.upcomingSince(status));
    }

    @Test
    void stillInPreregistration() {
        List<StatusPoint> status = List.of(s(0, false, false), s(3, true, false), s(4, true, false));
        assertEquals(D.plusDays(3), PlayAppEvents.upcomingSince(status));
        assertNull(PlayAppEvents.launchedOn(status));
    }

    @Test
    void earlyAccessCountsLikePreregistration() {
        List<StatusPoint> status = List.of(s(0, false, true), s(2, false, false));
        assertEquals(List.of(PlayAppEvents.PREREGISTER_OPENED, PlayAppEvents.LAUNCHED),
                PlayAppEvents.of(status, List.of()).stream().map(Event::type).toList());
    }

    @Test
    void aLiveAppNeverLaunchesAndUnknownDaysAreIgnored() {
        // released is never used: an app live from the first check has no LAUNCHED event.
        List<StatusPoint> status = List.of(s(0, false, false), s(1, null, null), s(2, false, false));
        assertEquals(List.of(), PlayAppEvents.of(status, List.of()));
        assertNull(PlayAppEvents.launchedOn(status));
    }

    @Test
    void installsMilestonesWhenTheBucketGoesUp() {
        List<InstallsPoint> installs = List.of(
                new InstallsPoint(D, 100_000L, "100,000+"),
                new InstallsPoint(D.plusDays(1), 100_000L, "100,000+"),
                new InstallsPoint(D.plusDays(2), null, null),
                new InstallsPoint(D.plusDays(3), 500_000L, "500,000+"));
        assertEquals(List.of(new Event(PlayAppEvents.INSTALLS_MILESTONE, D.plusDays(3), "100,000+", "500,000+")),
                PlayAppEvents.of(List.of(), installs));
    }
}

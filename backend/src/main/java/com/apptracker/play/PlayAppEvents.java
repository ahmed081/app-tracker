package com.apptracker.play;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Play-only app events (Milestone 11.1 §2), derived at read time from the
 * daily status and installs, like M9's NEW_VERSION. They are not chart events:
 * the event engine is untouched. Pure.
 * <ul>
 *   <li>PREREGISTER_OPENED: first seen with pre-registration (or early access) on;</li>
 *   <li>LAUNCHED: pre-registration or early access goes from on to off. Never from
 *       {@code released}, which Google often leaves empty on live apps (§0);</li>
 *   <li>INSTALLS_MILESTONE: the installs bucket goes up ("100,000+" → "500,000+").</li>
 * </ul>
 * Editors' Choice is not available from the library (§0), so there is no event for it.
 */
public final class PlayAppEvents {

    public static final String PREREGISTER_OPENED = "PREREGISTER_OPENED";
    public static final String LAUNCHED = "LAUNCHED";
    public static final String INSTALLS_MILESTONE = "INSTALLS_MILESTONE";

    /** One day's status, oldest first. upcoming = pre-registration or early access. */
    public record StatusPoint(LocalDate day, Boolean preregister, Boolean earlyAccess) {
        boolean upcoming() {
            return Boolean.TRUE.equals(preregister) || Boolean.TRUE.equals(earlyAccess);
        }

        boolean known() {
            return preregister != null || earlyAccess != null;
        }
    }

    public record InstallsPoint(LocalDate day, Long min, String text) {
    }

    /** from/to: the installs texts for a milestone; null otherwise. */
    public record Event(String type, LocalDate day, String from, String to) {
    }

    private PlayAppEvents() {
    }

    /** Every event, oldest first. */
    public static List<Event> of(List<StatusPoint> status, List<InstallsPoint> installs) {
        List<Event> out = new ArrayList<>();
        StatusPoint prev = null;
        for (StatusPoint s : status.stream().filter(StatusPoint::known).sorted(Comparator.comparing(StatusPoint::day)).toList()) {
            if (s.upcoming() && (prev == null || !prev.upcoming())) out.add(new Event(PREREGISTER_OPENED, s.day(), null, null));
            if (prev != null && prev.upcoming() && !s.upcoming()) out.add(new Event(LAUNCHED, s.day(), null, null));
            prev = s;
        }
        InstallsPoint last = null;
        for (InstallsPoint i : installs.stream().filter(x -> x.min() != null).sorted(Comparator.comparing(InstallsPoint::day)).toList()) {
            if (last != null && i.min() > last.min()) out.add(new Event(INSTALLS_MILESTONE, i.day(), last.text(), i.text()));
            last = i;
        }
        out.sort(Comparator.comparing(Event::day).thenComparing(Event::type));
        return out;
    }

    /** Day pre-registration (or early access) last opened, when still on now; else null. */
    public static LocalDate upcomingSince(List<StatusPoint> status) {
        List<Event> events = of(status, List.of());
        StatusPoint latest = status.stream().filter(StatusPoint::known).max(Comparator.comparing(StatusPoint::day)).orElse(null);
        if (latest == null || !latest.upcoming()) return null;
        return events.stream().filter(e -> e.type().equals(PREREGISTER_OPENED)).map(Event::day)
                .max(Comparator.naturalOrder()).orElse(null);
    }

    /** Day of the latest launch, when the app is live now; else null. */
    public static LocalDate launchedOn(List<StatusPoint> status) {
        StatusPoint latest = status.stream().filter(StatusPoint::known).max(Comparator.comparing(StatusPoint::day)).orElse(null);
        if (latest == null || latest.upcoming()) return null;
        return of(status, List.of()).stream().filter(e -> e.type().equals(LAUNCHED)).map(Event::day)
                .max(Comparator.naturalOrder()).orElse(null);
    }
}

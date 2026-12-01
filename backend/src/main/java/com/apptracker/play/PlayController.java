package com.apptracker.play;

import com.apptracker.play.PlayModel.DeveloperAppsResponse;
import com.apptracker.play.PlayModel.ExtrasResponse;
import com.apptracker.play.PlayModel.InstallsResponse;
import com.apptracker.play.PlayModel.ReviewsResponse;
import com.apptracker.play.PlayModel.SimilarResponse;
import com.apptracker.play.PlayModel.StatusResponse;
import com.apptracker.play.PlayModel.SuggestResponse;
import com.apptracker.play.PlayModel.UpcomingResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Google Play extras (Milestone 11.1). Play apps only: an Apple id is a 404,
 * and the App Store part of the site never calls these. Writes need the admin
 * key when ADMIN_KEY is set (WebConfig); reads are open.
 */
@RestController
@RequestMapping("/api/play")
public class PlayController {

    private final PlayService service;

    public PlayController(PlayService service) {
        this.service = service;
    }

    /** Installs history: precise when Google gives a count, else the ranges; with milestones. */
    @GetMapping("/apps/{packageName}/installs")
    public InstallsResponse installs(@PathVariable String packageName, @RequestParam(defaultValue = "90d") String range,
                                     @RequestParam(required = false) String country) {
        return service.installs(packageName, range, country);
    }

    /** Pre-registration, early access, launch date, Play Pass, in-app purchases and ads; Play app events. */
    @GetMapping("/apps/{packageName}/status")
    public StatusResponse status(@PathVariable String packageName, @RequestParam(required = false) String country) {
        return service.status(packageName, country);
    }

    /** Google's similar apps, with their current rank in tracked Play charts. */
    @GetMapping("/apps/{packageName}/similar")
    public SimilarResponse similar(@PathVariable String packageName, @RequestParam(required = false) String country) {
        return service.similar(packageName, country);
    }

    /** The developer's other apps, newest first, with ranks when charted. */
    @GetMapping("/apps/{packageName}/developer-apps")
    public DeveloperAppsResponse developerApps(@PathVariable String packageName,
                                               @RequestParam(required = false) String country) {
        return service.developerApps(packageName, country);
    }

    /** Daily review counts and rating mix, and the latest review texts (no user data). */
    @GetMapping("/apps/{packageName}/reviews")
    public ReviewsResponse reviews(@PathVariable String packageName, @RequestParam(defaultValue = "30d") String range,
                                   @RequestParam(required = false) String country) {
        return service.reviews(packageName, range, country);
    }

    /** Pre-registration games and games launched in the last 30 days. category: a Play genre id (e.g. 900006). */
    @GetMapping("/upcoming")
    public UpcomingResponse upcoming(@RequestParam(required = false) String country,
                                     @RequestParam(required = false) Integer category) {
        return service.upcoming(country, category);
    }

    /** Stored search suggestions over time for one term, plus the terms that have data. */
    @GetMapping("/suggest")
    public SuggestResponse suggest(@RequestParam(required = false) String term,
                                   @RequestParam(required = false) String country,
                                   @RequestParam(defaultValue = "30d") String range) {
        return service.suggest(term, country, range);
    }

    /** The extras' settings, their definitions (parameters, defaults, limits) and the request usage. */
    @GetMapping("/extras")
    public ExtrasResponse extras() {
        return service.extras();
    }

    /** Save settings (partial bodies change only what they name); 400 with field errors. */
    @PutMapping("/extras")
    public ExtrasResponse saveExtras(@RequestBody Map<String, Object> body) {
        return service.saveExtras(body);
    }
}

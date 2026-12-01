package com.apptracker.play;

import com.apptracker.play.PlayModel.CompareResponse;
import com.apptracker.play.PlayModel.DeveloperRanksResponse;
import com.apptracker.play.PlayModel.DeveloperResponse;
import com.apptracker.play.PlayModel.Glance;
import com.apptracker.play.PlayModel.ListingChangesResponse;
import com.apptracker.play.PlayModel.RanksResponse;
import com.apptracker.play.PlayModel.ReviewInsights;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The Google Play app page and developer pages (Milestone 11.2). Read only;
 * Google Play apps and developers only (anything else is a 404). App versions
 * with their release notes come from the existing /api/apps/{id}/versions.
 */
@RestController
@RequestMapping("/api/play")
public class PlayPageController {

    private final PlayPageService service;

    public PlayPageController(PlayPageService service) {
        this.service = service;
    }

    /** At-a-glance facts: installs, rating, update, content rating, business model, badges. */
    @GetMapping("/apps/{packageName}/glance")
    public Glance glance(@PathVariable String packageName, @RequestParam(required = false) String country) {
        return service.glance(packageName, country);
    }

    /** Current rank in every tracked Play chart (all countries), 7-day change and best in 30 days. */
    @GetMapping("/apps/{packageName}/ranks")
    public RanksResponse ranks(@PathVariable String packageName) {
        return service.ranks(packageName);
    }

    /** Store listing changes (title, summary, images, video, description), newest first. */
    @GetMapping("/apps/{packageName}/listing-changes")
    public ListingChangesResponse listingChanges(@PathVariable String packageName,
                                                 @RequestParam(defaultValue = "1y") String range,
                                                 @RequestParam(required = false) String country) {
        return service.listingChanges(packageName, range, country);
    }

    /** This app and up to 8 similar apps, side by side. */
    @GetMapping("/apps/{packageName}/compare")
    public CompareResponse compare(@PathVariable String packageName, @RequestParam(required = false) String country) {
        return service.compare(packageName, country);
    }

    /** Daily reviews, rating mix since the last update, replies, top complaint and praise terms. */
    @GetMapping("/apps/{packageName}/review-insights")
    public ReviewInsights reviewInsights(@PathVariable String packageName, @RequestParam(defaultValue = "30d") String range,
                                         @RequestParam(required = false) String country) {
        return service.reviewInsights(packageName, range, country);
    }

    /** A developer's games. sort: newest | rank | installs; filter: all | charted | new | preregistration. */
    @GetMapping("/developers/{developerId}")
    public DeveloperResponse developer(@PathVariable String developerId, @RequestParam(required = false) String country,
                                       @RequestParam(required = false) String sort,
                                       @RequestParam(required = false) String filter,
                                       @RequestParam(required = false) Integer limit,
                                       @RequestParam(required = false) String app) {
        return service.developer(developerId, country, sort, filter, limit, app);
    }

    /** Best rank per day of the developer's charted games (top 8). */
    @GetMapping("/developers/{developerId}/ranks")
    public DeveloperRanksResponse developerRanks(@PathVariable String developerId,
                                                 @RequestParam(required = false) String country,
                                                 @RequestParam(defaultValue = "30d") String range) {
        return service.developerRanks(developerId, country, range);
    }
}

package com.apptracker.manage;

import com.apptracker.config.Stores;
import com.apptracker.events.EventProcessor;
import com.apptracker.manage.ManageModel.CategoryUpdate;
import com.apptracker.manage.ManageModel.Country;
import com.apptracker.manage.ManageModel.CountryCreate;
import com.apptracker.manage.ManageModel.CountryUpdate;
import com.apptracker.manage.ManageModel.Genre;
import com.apptracker.manage.ManageModel.GenreUpdate;
import com.apptracker.manage.ManageModel.Rebuild;
import com.apptracker.manage.ManageModel.Rules;
import com.apptracker.manage.ManageModel.Status;
import com.apptracker.manage.ManageModel.Tracking;
import com.apptracker.manage.ManageModel.TrackingCountryUpdate;
import com.apptracker.manage.ManageModel.TrackingCreate;
import com.apptracker.manage.ManageModel.TrackingUpdate;
import com.apptracker.metadata.MetadataService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * The Settings menu's API. Open when ADMIN_KEY is empty; otherwise every
 * request needs the X-Admin-Key header (see WebConfig). Nothing is ever
 * deleted: "remove" means "switch off". Lists, switches, rules and status are
 * per store: {@code ?store=apple|play}, Apple when missing (Milestone 11).
 * Categories and tracking rows belong to one store through their genre.
 */
@RestController
@RequestMapping("/api/manage")
public class ManageController {

    private final ManageService service;
    private final RebuildJob rebuild;
    private final EventProcessor events;
    private final MetadataService metadata;

    public ManageController(ManageService service, RebuildJob rebuild, EventProcessor events, MetadataService metadata) {
        this.service = service;
        this.rebuild = rebuild;
        this.events = events;
        this.metadata = metadata;
    }

    @GetMapping("/countries")
    public List<Country> countries(@RequestParam(required = false) String store) {
        return service.countries(Stores.of(store));
    }

    @PostMapping("/countries")
    @ResponseStatus(HttpStatus.CREATED)
    public Country addCountry(@RequestParam(required = false) String store, @RequestBody CountryCreate body) {
        return service.addCountry(Stores.of(store), body);
    }

    @PatchMapping("/countries/{code}")
    public Country updateCountry(@PathVariable String code, @RequestParam(required = false) String store,
                                 @RequestBody CountryUpdate body) {
        return service.updateCountry(Stores.of(store), code, body);
    }

    @GetMapping("/genres")
    public List<Genre> genres(@RequestParam(required = false) String store) {
        return service.genres(Stores.of(store));
    }

    @PatchMapping("/genres/{id}")
    public Genre updateGenre(@PathVariable int id, @RequestBody GenreUpdate body) {
        return service.updateGenre(id, body.enabled());
    }

    @GetMapping("/tracking")
    public List<Tracking> tracking(@RequestParam(required = false) String store) {
        return service.trackings(Stores.of(store));
    }

    @PostMapping("/tracking")
    @ResponseStatus(HttpStatus.CREATED)
    public Tracking addTracking(@RequestBody TrackingCreate body) {
        return service.addTracking(body);
    }

    @PatchMapping("/tracking/{id}")
    public Tracking updateTracking(@PathVariable long id, @RequestBody TrackingUpdate body) {
        return service.updateTracking(id, body);
    }

    /** Adds the country to the tracking row, or switches it on/off there. */
    @PutMapping("/tracking/{id}/countries/{code}")
    public Tracking setTrackingCountry(@PathVariable long id, @PathVariable String code,
                                       @RequestBody TrackingCountryUpdate body) {
        return service.setTrackingCountry(id, code, body.active());
    }

    /**
     * Adds a category or changes one: its switch, its chart types and the settings
     * shared by them. Returns the category's tracking rows.
     */
    @PutMapping("/categories/{genreId}")
    public List<Tracking> saveCategory(@PathVariable int genreId, @RequestBody CategoryUpdate body) {
        return service.saveCategory(genreId, body);
    }

    @GetMapping("/rules")
    public Rules rules(@RequestParam(required = false) String store) {
        return service.rules(Stores.of(store));
    }

    @PutMapping("/rules")
    public Rules saveRules(@RequestParam(required = false) String store, @RequestBody EventRules body) {
        return service.saveRules(Stores.of(store), body);
    }

    /** Back to the application.yml defaults. */
    @DeleteMapping("/rules")
    public Rules resetRules(@RequestParam(required = false) String store) {
        return service.resetRules(Stores.of(store));
    }

    @GetMapping("/status")
    public Status status(@RequestParam(required = false) String store) {
        return service.status(Stores.of(store));
    }

    /** Process pending snapshots now instead of waiting for the next minute. */
    @PostMapping("/actions/process-events")
    public Map<String, Object> processEvents() {
        return Map.of("processedSnapshots", events.processAll());
    }

    /** Recompute one store's events with its current rules, in the background. Progress: /status. */
    @PostMapping("/actions/rebuild-events")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Rebuild rebuildEvents(@RequestParam(required = false) String store) {
        return rebuild.start(Stores.of(store));
    }

    /** Look up app details now instead of waiting for the next run. */
    @PostMapping("/actions/refresh-metadata")
    public MetadataService.RunSummary refreshMetadata() {
        return metadata.runOnce();
    }
}

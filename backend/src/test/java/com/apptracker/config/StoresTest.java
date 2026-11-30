package com.apptracker.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class StoresTest {

    @Test
    void missingStoreMeansApple() {
        assertEquals("apple", Stores.of(null));
        assertEquals("apple", Stores.of(" "));
        assertEquals("play", Stores.of("PLAY"));
        assertThrows(IllegalArgumentException.class, () -> Stores.of("amazon"));
    }

    @Test
    void appIdFormsCannotCollide() {
        assertEquals("apple", Stores.ofAppId("6738949114"));
        assertEquals("play", Stores.ofAppId("com.tongitsgo.play"));
        assertEquals("play", Stores.ofAppId("com.example_1.game2"));
        assertNull(Stores.ofAppId("tongits"));
        assertNull(Stores.ofAppId("1.2.3"));
        assertNull(Stores.ofAppId("com.x'; drop"));
        assertNull(Stores.ofAppId(null));
    }

    @Test
    void appleKeepsItsRulesKey() {
        assertEquals("event_rules", Stores.rulesKey(null));
        assertEquals("event_rules", Stores.rulesKey("apple"));
        assertEquals("event_rules_play", Stores.rulesKey("play"));
    }
}

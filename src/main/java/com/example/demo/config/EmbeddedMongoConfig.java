package com.example.demo.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration
@Profile("local")
public class EmbeddedMongoConfig {
    // This configuration class enables embedded MongoDB for the local profile
    // The Spring Boot 3+ auto-configuration will handle the embedded MongoDB setup
    // when the de.flapdoodle.embed.mongo.spring3x dependency is present
}

-- Runs before 01_schema.sql on the first container start.
-- Keycloak gets its own database so its tables never mix with application data.
CREATE DATABASE keycloak OWNER faa_user;

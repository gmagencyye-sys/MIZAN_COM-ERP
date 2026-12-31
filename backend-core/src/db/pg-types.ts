import pg from "pg";

// A SQL DATE is a calendar day, not an instant. node-pg turns it into local midnight by default, so
// toISOString() moved it one day back whenever the process time zone was east of UTC. Keep the text.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

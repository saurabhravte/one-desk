-- Counters are disposable: skip WAL. Only app_system (Express middleware, before a
-- tenant is known) reads or writes them.
ALTER TABLE rate_limit_hits SET UNLOGGED;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_hits TO app_system;

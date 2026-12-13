CREATE TABLE sessions(token TEXT PRIMARY KEY, role TEXT, expires INTEGER);
--> statement-breakpoint
CREATE TABLE docs(id TEXT PRIMARY KEY, owner TEXT, stage INTEGER, num TEXT UNIQUE, data TEXT, history TEXT, rev INTEGER);
--> statement-breakpoint
CREATE TABLE attempts(ip TEXT PRIMARY KEY, count INTEGER, untiltime INTEGER);

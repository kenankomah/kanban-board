# CompanyLens

## Company identity
Users can find UK companies by name or registration number.
Store registration numbers as strings because leading zeros and alphabetic
prefixes must survive the journey from search to the company profile.

## Company profile
Show the current company status, incorporation date and a link to the
official register. A profile must work when a user opens its URL directly.

## Filing timeline
After profile lookup works, show filing dates and descriptions.
A proposed strike-off and a completed dissolution are distinct events.

## Architecture decision
We chose PostgreSQL to keep relational company records and searchable
document embeddings in one database using pgvector.

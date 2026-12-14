# Product

register: product

## What it is
A personal web app for picking where to eat with friends in Singapore. One user (the owner) types a craving plus a mall and/or rough areas for each person (every input is optional); the app ranks food places by fairness of public-transport travel, Google rating, craving/cuisine match and average cost.

## Users and scene
Just the owner, planning for a group, on a phone, often standing somewhere in the evening with the group chat open. One hand, quick decisions, glare and crowds. No sign-in, sharing links or voting.

## Principles
- Fairness of travel is the headline idea; show who has the longest trip, always.
- Never hide that a value is estimated ("est.", "demo", "verify").
- Fast: re-ranking never triggers new API calls.
- Honest controls: nothing enabled that does nothing.
- Calm results: each card shows name, one line of facts, longest trip, real warnings, and two actions. Everything else is under Details. No ranking knobs, map or extras.
- Low effort: a craving and a mall alone must return results. Extra inputs refine, never gate.
- Say where data comes from and how the order is decided (the "How this works" sheet).

## Out of scope
Transit fares, shared shortlists, integration with other projects.

## Assumptions (inferred from the spec, no interview was possible)
Light, warm "kopitiam" tone; Singapore English copy; mobile-first with a usable desktop layout.

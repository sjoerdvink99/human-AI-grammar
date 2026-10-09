# Engineering Onboarding Guide

Welcome to the Nimbus platform team. During your first week you will set up your laptop, get access to the monorepo, and pair with an onboarding buddy. Access requests go through the #it-help channel and usually take one business day.

Your first task is to ship a small change to production. We pick a "good first issue" from the backlog. The change must pass CI, be reviewed by at least one engineer, and be deployed through the standard release train.

New engineers often struggle with the local development environment. The docker-compose setup needs at least 16 GB of RAM, and the seed script for the database takes around 20 minutes. If the seed fails, run `make reset-db` and try again.

By the end of week two you should join the on-call shadow rotation. Shadowing means you receive pages but the primary on-call engineer handles them.

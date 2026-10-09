# Postmortem: Checkout outage (March 14)

Summary: For 47 minutes, about 30% of checkout requests failed with HTTP 500 errors. Root cause was a database connection pool exhaustion after a configuration change reduced the pool size from 50 to 10.

Detection: The issue was detected by a customer support ticket, not by monitoring. Our alert on checkout error rate had a threshold of 50%, which was never reached.

What went well: Rollback took 6 minutes once the cause was identified. The incident channel was opened quickly and communication to support was clear.

Action items: lower the checkout error-rate alert threshold to 5%; add configuration change review for database settings; add a dashboard for connection pool usage. Owners: Priya (alerting), Tom (config review), Lena (dashboard).
